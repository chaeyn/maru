# 0042. The tidy job owns a note by the version it wrote

- Status: accepted
- Date: 2026-12-12
- Issue: #1749
- Related: spec [0074](../specs/0074-second-brain.md) (§2, §5.2, §5.3), [ADR 0040](0040-vault-tidy-runs-and-lock.md) (work from `tidied_version`), [ADR 0041](0041-vault-ingest-cursors.md), spec [0076](../specs/0076-model-call-usage.md) (usage kinds)

## Context

The job may write a note only while the note's version is the one the job last wrote (spec 0074 §2). Until now it checked `tidied_version`. Integrate also sets `tidied_version` on every note it reads. So after integrate read an `Index.md` that the person had edited, the person's version became `tidied_version`, and the next run treated the note as the job's again and overwrote the person's edit.

Ingest and integrate call a model, and every model call is metered in `model_usage` with a kind from a closed list (spec 0076).

## Decision

1. **A separate column, `vault_notes.job_version` (migration 76).** The job sets it on each note it writes, and on the empty `Home.md` and `Index.md` it seeds. `jobOwns` compares a note's version with `job_version` only. `tidied_version` still means "the job has read this version" and still finds the work. The migration copies `tidied_version` to `job_version` for notes marked `maru: tidy` and for `Home.md` and `Index.md`. Before integrate, only the job's own writes and ingest's raw files under `raw/` set `tidied_version`, and the copy covers neither raw files nor notes without `maru: tidy`, so it grants nothing new.
2. **A note the job writes is work for the next run.** A write sets `job_version` and leaves `tidied_version`, which replaces "the job marks every note it writes" in ADR 0040. So a summary that ingest writes to `Notes/` reaches integrate on the next run and gets a category. Integrate does not send `Home.md`, `Index.md`, or `Categories/` to the model. When only those changed, it marks them read with no model call. The seeded `Home.md` and `Index.md` still get both columns.
3. **A usage kind `vault-tidy` (migration 77).** `model_usage` is rebuilt with the kind in its CHECK list, and every row and index is kept. Ingest (`vaultTaskModel`), which used `catch-up` until now, and integrate both use it. The protocol lists it with the background kinds, and Settings → Usage shows it as "Notes tidying".

## Consequences

- Reading a note never gives the job the right to write it. A job note the person edits stays the person's until the person writes back the exact text the job wrote.
- After a run that wrote job files, the next run reads them and makes no model call unless other notes changed.
- Ownership does not depend on the `maru: tidy` front matter. The front matter still tells the person which notes the job keeps.
- An app older than this change rejects a `usage.tokens` answer that holds a `vault-tidy` row, so its usage screen shows its load error until the app updates. Other screens keep working. Nothing calls the tidy model until the person sets a fast task model.
