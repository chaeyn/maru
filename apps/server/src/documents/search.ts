import type { DatabaseSync } from "node:sqlite";
import { int, text, textOrNull } from "../db/rows.js";
import { MethodError } from "../protocol/errors.js";

const SEARCH_LIMIT = 20;

const MARK_BEFORE = "«";
const MARK_AFTER = "»";

interface SearchDocument {
  readonly id: string;
  readonly title: string;
  readonly path: string;
  readonly snippet: string;
  readonly updated: string;
}

interface Backlink {
  readonly id: string;
  readonly title: string;
  readonly kind: "link" | "embed" | "relation";
  readonly snippet: string;
}

interface StoredDocument {
  readonly rowId: number;
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly props: string;
  readonly parent: string | null;
  readonly updated: string;
  readonly trashed: boolean;
}

interface IndexedText {
  readonly title: string;
  readonly body: string;
  readonly props: string;
}

export function indexDocumentSearch(db: DatabaseSync, id: string, previous: IndexedText | null): void {
  const row = db.prepare("SELECT rowid AS row_id, title, body, props FROM documents WHERE id = ?").get(id);
  if (row === undefined) return;
  const rowId = int(row, "row_id");
  if (previous !== null) {
    db.prepare("INSERT INTO documents_fts (documents_fts, rowid, title, body, props) VALUES ('delete', ?, ?, ?, ?)").run(
      rowId,
      previous.title,
      previous.body,
      previous.props,
    );
  }
  db.prepare("INSERT INTO documents_fts (rowid, title, body, props) VALUES (?, ?, ?, ?)").run(
    rowId,
    text(row, "title"),
    text(row, "body"),
    text(row, "props"),
  );
}

export function searchDocuments(
  db: DatabaseSync,
  params: { readonly query: string; readonly limit?: number; readonly within?: string },
): { readonly documents: SearchDocument[] } {
  const words = params.query.trim().split(/\s+/u).filter((word) => word.length > 0);
  if (words.length === 0) return { documents: [] };
  const documents = loadDocuments(db);
  const byId = new Map(documents.map((document) => [document.id, document]));
  if (params.within !== undefined && !byId.has(params.within)) {
    throw new MethodError("not_found", `no document ${params.within}`);
  }
  const allowed = params.within === undefined ? null : subtree(documents, params.within);
  const long = words.filter((word) => characters(word) >= 3);
  const short = words.filter((word) => characters(word) < 3);
  let pool = documents.filter((document) => !document.trashed && (allowed === null || allowed.has(document.id)));
  if (long.length > 0) {
    const matched = ftsRowIds(db, long.map((word) => quoteFts(word)).join(" AND "));
    pool = pool.filter((document) => matched.has(document.rowId) && long.every((word) => containsFolded(document, word)));
  }
  if (short.length > 0) {
    pool = pool.filter((document) => short.every((word) => document.title.includes(word) || document.body.includes(word)));
  }
  const ranked = pool.map((document) => ({ document, titleRank: titleMatch(document.title, words) ? 0 : 1 }));
  ranked.sort((left, right) => compareHits(left, right));
  const limit = params.limit ?? SEARCH_LIMIT;
  return {
    documents: ranked.slice(0, limit).map((entry) => ({
      id: entry.document.id,
      title: entry.document.title,
      path: parentPath(byId, entry.document.id),
      snippet: snippetOf(entry.document, words),
      updated: entry.document.updated,
    })),
  };
}

export function backlinksFor(db: DatabaseSync, id: string): { readonly links: Backlink[] } {
  const exists = db.prepare("SELECT id FROM documents WHERE id = ?").get(id);
  if (exists === undefined) throw new MethodError("not_found", `no document ${id}`);
  const rows = db
    .prepare(
      `SELECT document_links.from_document, document_links.kind, document_links.target_text, documents.title, documents.body
       FROM document_links
       JOIN documents ON documents.id = document_links.from_document
       WHERE document_links.to_document = ?
       ORDER BY document_links.id`,
    )
    .all(id);
  const seen = new Map<string, number>();
  const links: Backlink[] = [];
  for (const row of rows) {
    const from = text(row, "from_document");
    const target = text(row, "target_text");
    const needle = target === id ? `maru://document/${id}` : `[[${target}`;
    const key = `${from}\n${needle}`;
    const occurrence = (seen.get(key) ?? 0) + 1;
    seen.set(key, occurrence);
    links.push({
      id: from,
      title: text(row, "title"),
      kind: linkKind(text(row, "kind")),
      snippet: lineAround(text(row, "body"), needle, occurrence),
    });
  }
  return { links };
}

function loadDocuments(db: DatabaseSync): StoredDocument[] {
  return db
    .prepare(
      `SELECT rowid AS row_id, id, title, body, props, parent, updated, trashed_at
       FROM documents`,
    )
    .all()
    .map((row) => ({
      rowId: int(row, "row_id"),
      id: text(row, "id"),
      title: text(row, "title"),
      body: text(row, "body"),
      props: text(row, "props"),
      parent: textOrNull(row, "parent"),
      updated: text(row, "updated"),
      trashed: textOrNull(row, "trashed_at") !== null,
    }));
}

function ftsRowIds(db: DatabaseSync, match: string): Set<number> {
  const rows = db.prepare("SELECT rowid AS row_id FROM documents_fts WHERE documents_fts MATCH ?").all(match);
  const ids = new Set<number>();
  for (const row of rows) ids.add(int(row, "row_id"));
  return ids;
}

function subtree(documents: readonly StoredDocument[], root: string): Set<string> {
  const children = new Map<string, string[]>();
  for (const document of documents) {
    if (document.parent === null) continue;
    const list = children.get(document.parent);
    if (list === undefined) children.set(document.parent, [document.id]);
    else list.push(document.id);
  }
  const ids = new Set<string>();
  const stack = [root];
  while (stack.length > 0) {
    const id = stack.pop();
    if (id === undefined || ids.has(id)) continue;
    ids.add(id);
    const next = children.get(id);
    if (next !== undefined) {
      for (const child of next) stack.push(child);
    }
  }
  return ids;
}

function parentPath(byId: ReadonlyMap<string, StoredDocument>, id: string): string {
  const titles: string[] = [];
  const seen = new Set<string>([id]);
  let parent = byId.get(id)?.parent ?? null;
  while (parent !== null && !seen.has(parent)) {
    seen.add(parent);
    const document = byId.get(parent);
    if (document === undefined) break;
    titles.push(document.title);
    parent = document.parent;
  }
  titles.reverse();
  return titles.join("/");
}

function containsFolded(document: StoredDocument, word: string): boolean {
  const needle = word.toLowerCase();
  return (
    document.title.toLowerCase().includes(needle) ||
    document.body.toLowerCase().includes(needle) ||
    document.props.toLowerCase().includes(needle)
  );
}

function titleMatch(title: string, words: readonly string[]): boolean {
  return words.every((word) => (characters(word) >= 3 ? title.toLowerCase().includes(word.toLowerCase()) : title.includes(word)));
}

function compareHits(
  left: { readonly document: StoredDocument; readonly titleRank: number },
  right: { readonly document: StoredDocument; readonly titleRank: number },
): number {
  if (left.titleRank !== right.titleRank) return left.titleRank - right.titleRank;
  if (left.document.updated !== right.document.updated) return left.document.updated < right.document.updated ? 1 : -1;
  if (left.document.id < right.document.id) return -1;
  if (left.document.id > right.document.id) return 1;
  return 0;
}

function snippetOf(document: StoredDocument, words: readonly string[]): string {
  const fields = [document.title, document.body, document.props];
  for (const field of fields) {
    const found = earliest(field, words);
    if (found !== null) return mark(field, found.at, found.length);
  }
  return "";
}

function earliest(field: string, words: readonly string[]): { readonly at: number; readonly length: number } | null {
  let best: { readonly at: number; readonly length: number } | null = null;
  for (const word of words) {
    const at = characters(word) >= 3 ? field.toLowerCase().indexOf(word.toLowerCase()) : field.indexOf(word);
    if (at < 0) continue;
    if (best === null || at < best.at) best = { at, length: word.length };
  }
  return best;
}

function mark(field: string, at: number, length: number): string {
  const from = Math.max(0, at - 40);
  const to = Math.min(field.length, at + length + 40);
  const prefix = from > 0 ? "…" : "";
  const suffix = to < field.length ? "…" : "";
  const text = `${prefix}${field.slice(from, at)}${MARK_BEFORE}${field.slice(at, at + length)}${MARK_AFTER}${field.slice(at + length, to)}${suffix}`;
  return text.replaceAll("\n", " ").replaceAll("\r", " ");
}

function lineAround(body: string, needle: string, occurrence: number): string {
  let from = 0;
  let seen = 0;
  while (from <= body.length) {
    const at = body.indexOf(needle, from);
    if (at < 0) return "";
    seen += 1;
    if (seen === occurrence) {
      const start = body.lastIndexOf("\n", at - 1) + 1;
      const endBreak = body.indexOf("\n", at);
      const line = body.slice(start, endBreak < 0 ? body.length : endBreak).trim();
      return line.length > 240 ? line.slice(0, 240) : line;
    }
    from = at + Math.max(needle.length, 1);
  }
  return "";
}

function linkKind(value: string): "link" | "embed" | "relation" {
  if (value === "link" || value === "embed" || value === "relation") return value;
  throw new Error("document link kind is not link, embed, or relation");
}

function quoteFts(word: string): string {
  return `"${word.replaceAll('"', '""')}"`;
}

function characters(word: string): number {
  return Array.from(word).length;
}
