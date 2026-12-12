# 0040. Log vault tidy runs and hold their lock in `vault_runs`

- Status: accepted
- Date: 2026-12-12
- Issue: #1748
- Related: spec [0074](../specs/0074-second-brain.md) (§5.1, §5.4 to §5.6), [ADR 0039](0039-vault-search-index-in-the-database.md) (`vault_notes`)

## Context

The background tidy job of spec 0074 runs every 30 minutes on one vault. It needs a lock that survives a crash, a backoff after failed model calls, a daily lint schedule, and a record that `maru vault` can print. It also needs to find the notes that changed since it last read them without asking git, because a vault may have no git and git history does not say what the job already handled.

## Decision

1. **One table, `vault_runs` (migration 74).** A row per run: `root`, `kind` (`tidy` or `lint`), `pid`, `started`, `ended`, the counts (`seen`, `written`, `proposals`, `input_tokens`, `output_tokens`), and `error`.
2. **The open row is the lock.** A unique partial index on `root` where `ended IS NULL` allows one open run per vault. A run that finds an open row younger than 30 minutes skips. An older one is closed with the error "the lock was taken over after 30 minutes" and the new run starts.
3. **Schedules and backoff are read from the rows, not kept in memory.** Lint is due when no lint run started in the last 24 hours. After 3 failed tidy runs in a row the next one waits 1 hour after the last failure, then 4, then 24. A restart keeps both.
4. **Work is found from `vault_notes`.** A note is work when `tidied_version` is not its `version`. A step marks the notes it handled with the version it read, so a note edited during the run is work again. The job marks every note it writes, so its own writes are not work. Notes in a private folder and in `Review/` are never work.
5. **Rows older than 90 days are deleted** when a run starts.

## Consequences

- A tidy run on a vault with no changes reads one indexed query and makes no model call.
- Lint and tidy are separate runs with separate rows, so a lint failure never delays model work and each run is at most one commit.
- The rows are derived data. Losing them restarts the lint schedule and clears the backoff, nothing more.
- Notes that existed before the first run are all work for it. Integrate (step 6) caps its input at 40 notes per run.
