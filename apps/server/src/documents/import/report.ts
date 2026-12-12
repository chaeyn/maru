import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { textOrNull } from "../../db/rows.js";
import { internalLinkCount } from "./links.js";
import { listDocumentRows, type DocumentRow } from "../record.js";
import { recordOf } from "./write.js";
import { lookupSource, REPORT_TITLE, reportSourceId } from "./sources.js";
import type { LinkFailure, MergeRecord, PossibleGroup, Tallies, TextFailure } from "./tallies.js";
import type {
  AttachmentFailure,
  ExternalFile,
  ImportCounts,
  ImportKind,
  ImportRole,
  MissingItem,
  NamedCount,
  SkippedItem,
} from "./types.js";

interface ReportInput {
  readonly kind: ImportKind;
  readonly label: string;
  readonly runId: string;
  readonly started: string;
  readonly finished: string;
  readonly source: ImportCounts;
  readonly imported: ImportCounts;
  readonly skipped: readonly SkippedItem[];
  readonly missing: readonly MissingItem[];
  readonly attachmentFailures: readonly AttachmentFailure[];
  readonly externalFiles: readonly ExternalFile[];
  readonly brokenLinks: readonly LinkFailure[];
  readonly missingLinks: readonly LinkFailure[];
  readonly textCheck: readonly TextFailure[];
  readonly merged: readonly MergeRecord[];
  readonly possible: readonly PossibleGroup[];
  readonly created: number;
  readonly updated: number;
  readonly attachmentsBySource: Readonly<Record<string, number>>;
  readonly rerunFailed: boolean;
  readonly ownerConfirmed: boolean;
  readonly titleOf: (documentId: string) => string;
}

interface BuiltReport {
  readonly markdown: string;
  readonly pass: string;
  readonly document: Record<string, unknown>;
}

function safeLabel(label: string): string {
  const cleaned = label.replace(/[^A-Za-z0-9._-]/g, "-").replace(/^-+|-+$/g, "");
  const trimmed = cleaned.length === 0 ? "label" : cleaned;
  return trimmed.slice(0, 80);
}

export function reportFolderName(kind: ImportKind, label: string, started: string): string {
  return `documents-${kind}-${safeLabel(label)}-${started.slice(0, 10)}`;
}

export function writeReportFiles(directory: string, markdown: string, document: unknown): void {
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, "report.md"), markdown);
  writeFileSync(join(directory, "report.json"), `${JSON.stringify(document, null, 2)}\n`);
}

export function countImported(
  db: DatabaseSync,
  kind: ImportKind,
  label: string,
  rootId: string,
  tallies: Tallies,
): ImportCounts {
  const reportId = lookupSource(db, kind, reportSourceId(label));
  const tree = descendants(db, rootId).filter((row) => row.id !== reportId && row.title !== REPORT_TITLE);
  const collectionIds = new Set(tree.filter((row) => row.kind === "collection").map((row) => row.id));
  let pages = 0;
  let collections = 0;
  let rows = 0;
  let internalLinks = 0;
  const properties = new Map<string, number>();
  const propertyValues = new Map<string, number>();
  for (const row of tree) {
    internalLinks += internalLinkCount(row.body);
    if (row.kind === "collection") {
      collections += 1;
      const size = schemaSize(row.schema);
      properties.set(row.title, (properties.get(row.title) ?? 0) + size);
      continue;
    }
    if (row.parent !== null && collectionIds.has(row.parent)) {
      rows += 1;
      addPropertyValues(propertyValues, schemaOf(parentSchema(tree, row.parent)), row.props);
      continue;
    }
    pages += 1;
  }
  return {
    pages,
    collections,
    rows,
    properties: namedFrom(properties),
    propertyValues: namedFrom(propertyValues),
    relationEdges: relationCounts(db, tree, collectionIds),
    attachments: importedAttachments(tallies),
    internalLinks,
  };
}

export function buildReport(input: ReportInput): BuiltReport {
  const lines = passLines(input);
  const pass = lines.length === 0 ? "PASS" : ["FAIL", ...lines].join("\n");
  const markdown = render(input, pass);
  return {
    markdown,
    pass,
    document: {
      runId: input.runId,
      kind: input.kind,
      label: input.label,
      started: input.started,
      finished: input.finished,
      pass,
      failures: lines,
      source: input.source,
      imported: input.imported,
      skipped: input.skipped,
      missing: input.missing,
      attachmentFailures: input.attachmentFailures,
      externalFiles: input.externalFiles,
      brokenLinks: input.brokenLinks,
      missingLinks: input.missingLinks,
      textCheck: input.textCheck,
      merged: input.merged,
      possible: input.possible,
      created: input.created,
      updated: input.updated,
    },
  };
}

function passLines(input: ReportInput): string[] {
  const lines: string[] = [];
  if (input.missing.length > 0) lines.push("Missing is not empty");
  gap(lines, "pages", input.source.pages, input.imported.pages, roleExplained("page", input));
  gap(lines, "collections", input.source.collections, input.imported.collections, roleExplained("collection", input));
  gap(lines, "rows", input.source.rows, input.imported.rows, roleExplained("row", input));
  if (!namedEqual(input.source.propertyValues, input.imported.propertyValues)) {
    lines.push("Counts do not match for property values");
  }
  if (!namedEqual(input.source.relationEdges, input.imported.relationEdges)) {
    lines.push("Counts do not match for relation edges");
  }
  gap(lines, "attachments", input.source.attachments, input.imported.attachments, attachmentExplained(input));
  if (!namedEqual(input.source.properties, input.imported.properties)) {
    lines.push("Counts do not match for properties");
  }
  if (input.attachmentFailures.length > 0) lines.push("Attachments has a failed download");
  if (input.missingLinks.length > 0) lines.push("Links has a target that was not imported");
  if (input.textCheck.length > 0) lines.push("Text check is not empty");
  if (input.rerunFailed) lines.push("A second run created or updated documents");
  if (!input.ownerConfirmed) lines.push("The owner has not confirmed the report");
  return lines;
}

function gap(lines: string[], field: string, source: number, imported: number, explained: number): void {
  if (source - imported === explained) return;
  lines.push(`Counts do not match for ${field}`);
}

function roleExplained(role: ImportRole, input: ReportInput): number {
  let total = 0;
  for (const item of input.merged) if (item.role === role) total += 1;
  for (const item of input.missing) if (item.role === role) total += 1;
  for (const item of input.skipped) if (item.role === role) total += item.count;
  return total;
}

function attachmentExplained(input: ReportInput): number {
  const merged = new Set(input.merged.map((item) => item.sourceId));
  let total = 0;
  for (const sourceId of merged) total += input.attachmentsBySource[sourceId] ?? 0;
  for (const item of input.missing) if (item.role === "attachment") total += 1;
  for (const item of input.skipped) if (item.role === "attachment") total += item.count;
  return total;
}

function render(input: ReportInput, pass: string): string {
  return [
    "# Import report",
    "",
    `Run \`${input.runId}\`.`,
    "",
    "## Counts",
    "",
    "| Item | Source | Imported |",
    "| --- | --- | --- |",
    countRow("Pages", input.source.pages, input.imported.pages),
    countRow("Collections", input.source.collections, input.imported.collections),
    countRow("Rows", input.source.rows, input.imported.rows),
    countRow("Attachments", input.source.attachments, input.imported.attachments),
    countRow("Internal links", input.source.internalLinks, input.imported.internalLinks),
    "",
    namedSection("Properties per collection", input.source.properties, input.imported.properties),
    "",
    namedSection("Property values", input.source.propertyValues, input.imported.propertyValues),
    "",
    namedSection("Relation edges", input.source.relationEdges, input.imported.relationEdges),
    "",
    "## Not imported by rule",
    "",
    input.skipped.length === 0 ? "None." : input.skipped.map(skippedLine).join("\n"),
    "",
    "## Missing",
    "",
    input.missing.length === 0 ? "None." : input.missing.map(missingLine).join("\n"),
    "",
    "## Attachments",
    "",
    input.attachmentFailures.length === 0 ? "No failed download." : input.attachmentFailures.map(failureLine).join("\n"),
    "",
    "External files:",
    "",
    input.externalFiles.length === 0 ? "None." : input.externalFiles.map(externalLine).join("\n"),
    "",
    "## Links",
    "",
    "Broken in the source:",
    "",
    input.brokenLinks.length === 0 ? "None." : input.brokenLinks.map((link) => linkLine(link, input.titleOf)).join("\n"),
    "",
    "Target not imported:",
    "",
    input.missingLinks.length === 0 ? "None." : input.missingLinks.map((link) => linkLine(link, input.titleOf)).join("\n"),
    "",
    "## Text check",
    "",
    input.textCheck.length === 0 ? "None." : input.textCheck.map(textLine).join("\n"),
    "",
    "## Duplicates",
    "",
    "Merged:",
    "",
    input.merged.length === 0 ? "None." : input.merged.map(mergedLine).join("\n"),
    "",
    "Possible:",
    "",
    input.possible.length === 0 ? "None." : input.possible.map(possibleLine).join("\n"),
    "",
    "## Changes on re-run",
    "",
    `Created: ${String(input.created)}`,
    `Updated: ${String(input.updated)}`,
    "",
    "## Pass",
    "",
    pass,
    "",
  ].join("\n");
}

function countRow(name: string, source: number, imported: number): string {
  return `| ${name} | ${String(source)} | ${String(imported)} |`;
}

function namedSection(title: string, source: readonly NamedCount[], imported: readonly NamedCount[]): string {
  const names = namesOf(source, imported);
  if (names.length === 0) return `### ${title}\n\nNone.`;
  const lines = names.map((name) => `| ${name} | ${String(countOf(source, name))} | ${String(countOf(imported, name))} |`);
  return [`### ${title}`, "", "| Name | Source | Imported |", "| --- | --- | --- |", ...lines].join("\n");
}

function skippedLine(item: SkippedItem): string {
  const detail = item.title === undefined ? item.rule : `${item.rule} (${item.title})`;
  return `- ${detail}: ${String(item.count)}`;
}

function missingLine(item: MissingItem): string {
  const title = item.title === undefined ? item.sourceId : item.title;
  return `- ${title} (\`${item.sourceId}\`): ${item.reason}`;
}

function failureLine(item: AttachmentFailure): string {
  return `- ${item.page}: ${item.name} (${item.reason})`;
}

function externalLine(item: ExternalFile): string {
  return `- ${item.page}: ${item.url}`;
}

function linkLine(link: LinkFailure, titleOf: (documentId: string) => string): string {
  const title = titleOf(link.documentId);
  return `- [${title}](maru://document/${link.documentId}) target \`${link.target}\` (${link.label})`;
}

function textLine(item: TextFailure): string {
  return `- ${item.title} (\`${item.sourceId}\`)`;
}

function mergedLine(item: MergeRecord): string {
  return `- ${item.title}: \`${item.sourceId}\` merged into \`${item.keptSourceId}\``;
}

function possibleLine(group: PossibleGroup): string {
  const links = group.documents.map((document) => `[${group.title}](maru://document/${document.documentId}) (\`${document.sourceId}\`)`);
  return `- ${links.join(" and ")}`;
}

function namesOf(left: readonly NamedCount[], right: readonly NamedCount[]): string[] {
  const names = new Set<string>();
  for (const item of left) names.add(item.name);
  for (const item of right) names.add(item.name);
  return [...names].sort((a, b) => a.localeCompare(b));
}

function countOf(items: readonly NamedCount[], name: string): number {
  let total = 0;
  for (const item of items) if (item.name === name) total += item.count;
  return total;
}

function namedEqual(left: readonly NamedCount[], right: readonly NamedCount[]): boolean {
  const names = namesOf(left, right);
  return names.every((name) => countOf(left, name) === countOf(right, name));
}

function descendants(db: DatabaseSync, rootId: string): DocumentRow[] {
  const rows = listDocumentRows(db).filter((row) => row.trashedAt === null);
  const byParent = new Map<string, DocumentRow[]>();
  for (const row of rows) {
    if (row.parent === null) continue;
    const list = byParent.get(row.parent);
    if (list === undefined) byParent.set(row.parent, [row]);
    else list.push(row);
  }
  const out: DocumentRow[] = [];
  const stack = [...(byParent.get(rootId) ?? [])];
  const seen = new Set<string>();
  while (stack.length > 0) {
    const row = stack.pop();
    if (row === undefined || seen.has(row.id)) continue;
    seen.add(row.id);
    out.push(row);
    const children = byParent.get(row.id);
    if (children !== undefined) stack.push(...children);
  }
  return out;
}

function parentSchema(rows: readonly DocumentRow[], parentId: string): string | null {
  for (const row of rows) if (row.id === parentId) return row.schema;
  return null;
}

function schemaOf(schema: string | null): Record<string, unknown> | null {
  if (schema === null) return null;
  try {
    const parsed = JSON.parse(schema) as unknown;
    const record = recordOf(parsed);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    return record;
  } catch {
    return null;
  }
}

function schemaSize(schema: string | null): number {
  const record = schemaOf(schema);
  return record === null ? 0 : Object.keys(record).length;
}

function addPropertyValues(totals: Map<string, number>, schema: Record<string, unknown> | null, propsJson: string): void {
  let parsed: unknown;
  try {
    parsed = JSON.parse(propsJson) as unknown;
  } catch {
    return;
  }
  const props = recordOf(parsed);
  for (const [key, value] of Object.entries(props)) {
    if (!present(value)) continue;
    const name = propertyName(schema, key);
    totals.set(name, (totals.get(name) ?? 0) + 1);
  }
}

function propertyName(schema: Record<string, unknown> | null, id: string): string {
  if (schema === null) return id;
  const value = schema[id];
  const fields = recordOf(value);
  const name = fields.name;
  return typeof name === "string" && name.length > 0 ? name : id;
}

function present(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return value.length > 0;
  if (typeof value === "number" || typeof value === "boolean") return true;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "object") return Object.keys(value).length > 0;
  return false;
}

function relationCounts(db: DatabaseSync, rows: readonly DocumentRow[], collectionIds: ReadonlySet<string>): NamedCount[] {
  const rowIds = rows.filter((row) => row.parent !== null && collectionIds.has(row.parent)).map((row) => row.id);
  if (rowIds.length === 0) return [];
  const marks = rowIds.map(() => "?").join(", ");
  const found = db
    .prepare(`SELECT from_document, property_id FROM document_links WHERE kind = 'relation' AND from_document IN (${marks})`)
    .all(...rowIds);
  const schemaById = new Map(rows.map((row) => [row.id, row.schema]));
  const parentById = new Map(rows.map((row) => [row.id, row.parent]));
  const totals = new Map<string, number>();
  for (const item of found) {
    const property = textOrNull(item, "property_id");
    if (property === null) continue;
    const from = textOrNull(item, "from_document");
    const parent = from === null ? null : (parentById.get(from) ?? null);
    const schema = parent === null ? null : schemaOf(schemaById.get(parent) ?? null);
    const name = propertyName(schema, property);
    totals.set(name, (totals.get(name) ?? 0) + 1);
  }
  return namedFrom(totals);
}

function importedAttachments(tallies: Tallies): number {
  const merged = new Set(tallies.merged.map((item) => item.sourceId));
  let total = 0;
  for (const [sourceId, count] of Object.entries(tallies.attachments)) {
    if (!merged.has(sourceId)) total += count;
  }
  return total;
}

function namedFrom(totals: ReadonlyMap<string, number>): NamedCount[] {
  return [...totals.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
