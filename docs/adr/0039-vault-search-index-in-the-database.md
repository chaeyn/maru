# 0039. Keep the vault search index in the server database

- Status: accepted
- Date: 2026-12-12
- Issue: #1733
- Related: spec [0074](../specs/0074-second-brain.md) (§4.1, §4.2), spec [0052](../specs/0052-notes-vault.md) (§2 the index), spec [0062](../specs/0062-long-term-memory.md) (`terms()`), [ADR 0021](0021-notes-in-an-obsidian-vault.md)

## Context

`search_documents` scanned every note in memory for each query word as a substring. It had no term weighting, so a common word in a long note outranked a rare word in a short one, and every query read every body. The vault is files, so no FTS table covered it. The `documents_fts` table of spec 0040 uses the `trigram` tokenizer, which cannot match a two-letter Korean word such as `보안`.

## Decision

1. **Two tables in the server database (migration 73).** `vault_notes` holds one row per note path with its `version`, `updated`, front matter `source`, and columns that later steps of spec 0074 fill (`owner_job`, `tidied_version`, `uses`, `last_used`). `vault_fts` is an FTS5 table with the columns `title`, `aliases`, `tags`, and `terms`, joined to `vault_notes` by `rowid`.
2. **Text is tokenized in TypeScript, not by SQLite.** Every column holds `terms()` from `memory/rank.ts` joined by spaces, and the FTS5 tokenizer is `unicode61 remove_diacritics 2`, which only splits on those spaces. The query goes through the same function, so Korean particles are removed and two-letter words match, and recall and the vault rank text the same way.
3. **The files stay the source of truth.** The tables are an index that is rebuilt from the files. The setting `vault.index.root` names the vault the rows belong to. When another vault opens, both tables are emptied and rebuilt. When the same vault opens again, only notes whose `version` changed are written to FTS, and rows for missing files are removed. The watcher and Maru's own writes update one note per transaction.
4. **`NoteIndex` stays in memory** for link resolution, backlinks, moves, lists, and snippets. Both are filled from the same file read. `NoteIndex.search` is deleted.

## Consequences

- Search is ranked by `bm25(vault_fts, 10.0, 8.0, 5.0, 1.0)`, and needs at least half of the query's distinct terms. The median query on a synthetic 3,000-note vault takes about 2.5 ms (`npm run bench:vault`).
- The database grows by the token text of every note, about the size of the notes. A deleted vault leaves its rows until another vault opens.
- Opening a vault still reads and parses every file for `NoteIndex`. Only the FTS write is skipped for unchanged notes.
- Tag and child-tag filters run on the in-memory notes after the FTS query, which then has no `LIMIT`. Folder filters run in SQL.
- A query uses at most 16 distinct terms.
