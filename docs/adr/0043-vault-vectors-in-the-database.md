# 0043. Note vectors live in the server database

- Status: accepted
- Date: 2026-12-12
- Issue: #1755
- Related: spec [0074](../specs/0074-second-brain.md) (§3, §6), [ADR 0039](0039-vault-search-index-in-the-database.md) (the FTS index)

## Context

Semantic search is optional (spec 0074 §6). When the person sets an OpenAI-compatible embeddings server, notes need vectors that survive a restart and are refreshed only when a note changes. A person moving from a separate notes stack may already run a vector store. Spec 0074 rules out a vector database dependency and a downloaded model.

Private folders and local-only sources (§3) may reach only a local embeddings server.

## Decision

1. **A table `vault_vectors (path, chunk, version, vector BLOB)` (migration 78).** One row per chunk of a note, keyed by `(path, chunk)`. `vector` holds float32 numbers. `version` is the note version the chunk was cut from, so a note is embedded again only when its version changes. Rows are derived data, like `vault_notes` and `vault_fts`.
2. **One setting names the server, another names the vectors.** `vault.embeddings` holds `{ url, model? }`, set by `maru vault embeddings`. `vault.vectors.source` holds the vault root, the URL, and the model the stored rows came from. When either changes, the table is emptied before the next refresh, because vectors from two models or two vaults cannot be compared. Search uses no vectors until the rows match the current source.
3. **Refresh in the background, query in the request.** A job runs every minute (first after 10 seconds) and after `vault.embeddings`. It drops rows of removed notes and of notes the current server may not get, then sends changed notes in requests of at most 64 chunks. A query is embedded with a 1.5 second timeout. Vectors are kept in memory after the first query and compared by cosine.
4. **The local rule is decided from the URL.** A server is local when its host is `localhost`, a loopback address, 10/8, 172.16/12, 192.168/16, or 100.64/10. A host name that only resolves to such an address is external. The refresh filters private and local-only notes before any request to an external server.
5. **No vector store or API key.** Maru keeps its own vectors and sends no credentials. A server that needs a key is not supported in this step.

## Consequences

- Turning embeddings off, or pointing them at another server, costs a full re-embed and nothing else.
- About 10 000 chunks of 768 numbers take 30 MB in memory once a search has used them.
- Switching from a local to an external server deletes the stored vectors of private and local-only notes on the next refresh. They are never sent to the external server.
- When the server does not answer, search returns the FTS result, `maru vault` prints the spec's line, and Setup check shows it.
