# 0041. Track vault ingest with tidied versions and a per-conversation cursor

- Status: accepted
- Date: 2026-12-12
- Issue: #1750
- Related: spec [0074](../specs/0074-second-brain.md) (§5.2), [ADR 0040](0040-vault-tidy-runs-and-lock.md) (`vault_runs`, work from `vault_notes`)

## Context

Ingest (spec 0074 §5.2) turns raw files and idle conversations into summary notes. It must not summarize the same source twice, must summarize a raw file again when it changes, and must leave a failed item for the next run. Raw files are vault notes, but conversations live in the database, where the vault index cannot see them.

## Decision

1. **Raw files use `tidied_version`.** A file under `raw/` whose `version` differs from `tidied_version` is ingest work, kept apart from the notes that integrate reads. Ingest marks the file with the version it read once its summary is written. A changed file is work again, and its summary is rewritten in place while the job still owns it, or proposed as an `edit` once someone else edited it.
2. **Conversations use one new table, `vault_ingest` (migration 75).** A row per vault root and conversation holds `through_seq`, the last message row a summary covers. A conversation is work when it is idle for 6 hours and has at least 10 rows from the person or the bot's replies after that seq. Ingest moves the cursor after the note is written.
3. **A failed model call stops the step.** Items done before it keep their marks, and the run fails, so the backoff of ADR 0040 applies.

## Consequences

- A summary that the person deletes is not written again unless its raw file or conversation changes.
- Switching to another vault starts every conversation's cursor at 0 for that vault, so it gets its own summaries.
- A long conversation is ingested in parts of at most 12 000 characters, one part per run.
- The rows are derived data. Losing them makes ingest summarize the covered conversations again.
