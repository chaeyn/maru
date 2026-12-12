import type { DatabaseSync } from "node:sqlite";
import { text } from "../../db/rows.js";
import type { ImportKind } from "./types.js";

const ALIAS = "alias:";

export function rootSourceId(label: string): string {
  return `maru:root:${label}`;
}

export function reportSourceId(label: string): string {
  return `maru:report:${label}`;
}

export function rootTitle(kind: ImportKind, label: string): string {
  return kind === "notion" ? `Notion: ${label}` : `Vault: ${label}`;
}

export function importAuthor(kind: ImportKind): string {
  return `import:${kind}`;
}

export const REPORT_TITLE = "Import report";

export function isReservedSource(sourceId: string): boolean {
  return sourceId.startsWith("maru:root:") || sourceId.startsWith("maru:report:");
}

function aliasRowId(documentId: string, sourceId: string): string {
  return `${ALIAS}${documentId}/${sourceId}`;
}

function documentIdFromRow(rowId: string): string {
  if (!rowId.startsWith(ALIAS)) return rowId;
  const rest = rowId.slice(ALIAS.length);
  const slash = rest.indexOf("/");
  return slash === -1 ? rest : rest.slice(0, slash);
}

export function lookupSource(db: DatabaseSync, kind: ImportKind, sourceId: string): string | null {
  const found = lookupBinding(db, kind, sourceId);
  return found === null ? null : found.documentId;
}

export function lookupBinding(
  db: DatabaseSync,
  kind: ImportKind,
  sourceId: string,
): { readonly documentId: string; readonly alias: boolean } | null {
  const row = db.prepare("SELECT row_id FROM import_sources WHERE kind = ? AND source_id = ?").get(kind, sourceId);
  if (row === undefined) return null;
  const rowId = text(row, "row_id");
  return { documentId: documentIdFromRow(rowId), alias: rowId.startsWith(ALIAS) };
}

export function primarySourceId(db: DatabaseSync, kind: ImportKind, documentId: string): string | null {
  const row = db.prepare("SELECT source_id FROM import_sources WHERE kind = ? AND row_id = ?").get(kind, documentId);
  if (row === undefined) return null;
  return text(row, "source_id");
}

export function sourceDocumentMap(db: DatabaseSync, kind: ImportKind): Map<string, string> {
  const map = new Map<string, string>();
  const rows = db.prepare("SELECT source_id, row_id FROM import_sources WHERE kind = ?").all(kind);
  for (const row of rows) {
    map.set(text(row, "source_id"), documentIdFromRow(text(row, "row_id")));
  }
  return map;
}

export function bindSource(db: DatabaseSync, kind: ImportKind, sourceId: string, documentId: string, primary: boolean): void {
  const rowId = primary ? documentId : aliasRowId(documentId, sourceId);
  db.prepare("INSERT INTO import_sources (kind, source_id, row_id) VALUES (?, ?, ?)").run(kind, sourceId, rowId);
}
