import { internalLinkCount } from "../links.js";
import type { AttachmentFailure, ConvertedDocument, ExternalFile, ImportCounts, MissingItem, NamedCount, SkippedItem } from "../types.js";
import { escapePlain } from "./blocks.js";
import { asString, notionId, recordOf, type NotionClient, type NotionPage } from "./client.js";
import { downloadFile } from "./files.js";
import { inventoryGaps, readInventory } from "./inventory.js";
import { mapSources, readProperty, schemaOf, type HostedPropertyFile, type MappedField, type MappedSource } from "./properties.js";
import type { TextPiece } from "./split.js";

const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

export interface NotionBuilt {
  readonly sourceId: string;
  readonly kind: "page" | "collection";
  readonly title: string;
  readonly created: string;
  readonly updated: string;
  readonly piece: TextPiece;
  readonly attachments: readonly { readonly name: string }[];
  readonly props: Record<string, unknown>;
  readonly schema: Record<string, unknown> | null;
  readonly views: readonly unknown[] | null;
  readonly childIds: readonly string[];
  readonly row: boolean;
  parentSourceId: string | null;
  parentBlockId: string | null;
  position: string;
}

export interface RenderedBody {
  readonly piece: TextPiece;
  readonly attachments: readonly { readonly name: string }[];
  readonly childIds: readonly string[];
  readonly externalFiles: readonly { readonly url: string }[];
  readonly failures: readonly { readonly name: string; readonly reason: string }[];
  readonly skipped: ReadonlyMap<string, number>;
}

interface DatabaseRead {
  readonly built: NotionBuilt[];
  readonly failures: readonly AttachmentFailure[];
  readonly externalFiles: readonly ExternalFile[];
  readonly skipped: readonly SkippedItem[];
  readonly blockSkips: ReadonlyMap<string, number>;
  readonly seenIds: ReadonlySet<string>;
  readonly archived: number;
}

interface ReadDatabasesOptions {
  readonly client: NotionClient;
  readonly titles: Map<string, string>;
  readonly renderBody: (id: string) => Promise<RenderedBody>;
  readonly storeFile: (name: string, type: string, bytes: Uint8Array) => Promise<string>;
  readonly fetchImpl: typeof fetch;
  readonly nowMs: number;
  readonly dryRun: boolean;
}

interface RawSource {
  readonly id: string;
  readonly title: string;
  readonly created: string;
  readonly updated: string;
  readonly parentSourceId: string | null;
  readonly parentBlockId: string | null;
  readonly queryPath: string;
  readonly properties: Record<string, unknown>;
  readonly piece: TextPiece;
}

export async function readNotionDatabases(options: ReadDatabasesOptions): Promise<DatabaseRead> {
  const seen = new Set<string>();
  const listed = await options.client.searchDatabases();
  const sources: RawSource[] = [];
  const pages: NotionBuilt[] = [];
  let archived = 0;
  for (const item of listed) {
    const loaded = await loadDatabase(options.client, item, seen);
    if (loaded === null) continue;
    if (loaded.archived) {
      archived += loaded.archived;
      continue;
    }
    pages.push(...loaded.pages);
    sources.push(...loaded.sources);
  }
  const mapped = new Map(mapSources(sources.map((source) => ({ id: source.id, properties: source.properties }))).map((source) => [source.id, source]));
  const fields: MappedField[] = [];
  for (const source of mapped.values()) fields.push(...source.fields);
  const built: NotionBuilt[] = [...pages];
  for (const source of sources) {
    const schema = mapped.get(source.id);
    options.titles.set(source.id, source.title);
    built.push(collectionOf(source, schema));
  }
  const pending: { readonly page: NotionPage; readonly parent: string; readonly fields: readonly MappedField[] }[] = [];
  for (const source of sources) {
    const rows = await options.client.queryRows(source.queryPath);
    const sourceFields = mapped.get(source.id)?.fields ?? [];
    for (const page of rows) {
      seen.add(page.id);
      if (page.archived) {
        archived += 1;
        continue;
      }
      options.titles.set(page.id, page.title);
      pending.push({ page, parent: source.id, fields: sourceFields });
    }
  }
  const failures: AttachmentFailure[] = [];
  const externalFiles: ExternalFile[] = [];
  const blockSkips = new Map<string, number>();
  for (const [index, row] of pending.entries()) {
    built.push(await buildRow(row.page, row.parent, row.fields, index, options, failures, externalFiles, blockSkips));
  }
  return {
    built,
    failures,
    externalFiles,
    skipped: skippedOf(fields, sources.length),
    blockSkips,
    seenIds: seen,
    archived,
  };
}

export function notionCounts(documents: readonly ConvertedDocument[], missing: readonly MissingItem[]): ImportCounts {
  const collectionIds = new Set(documents.filter((document) => document.kind === "collection").map((document) => document.sourceId));
  const schemaById = new Map(
    documents.filter((document) => document.kind === "collection").map((document) => [document.sourceId, document.schema ?? {}]),
  );
  let pages = 0;
  let collections = 0;
  let rows = 0;
  let attachments = 0;
  let links = 0;
  const properties = new Map<string, number>();
  const propertyValues = new Map<string, number>();
  const relationEdges = new Map<string, number>();
  const reverseNames = new Map<string, Set<string>>();
  for (const document of documents) {
    links += internalLinkCount(document.body);
    attachments += document.attachments?.length ?? 0;
    if (document.kind === "collection") {
      collections += 1;
      properties.set(document.title, (properties.get(document.title) ?? 0) + Object.keys(document.schema ?? {}).length);
      continue;
    }
    if (document.parentSourceId !== null && collectionIds.has(document.parentSourceId)) {
      rows += 1;
      const schema = schemaById.get(document.parentSourceId) ?? null;
      addValues(propertyValues, schema, document.props ?? {});
      addEdges(relationEdges, reverseNames, schema, schemaById, document.props ?? {});
      continue;
    }
    pages += 1;
  }
  for (const names of reverseNames.values()) {
    for (const name of names) propertyValues.set(name, (propertyValues.get(name) ?? 0) + 1);
  }
  for (const item of missing) {
    if (item.role === "page") pages += 1;
    else if (item.role === "collection") collections += 1;
    else if (item.role === "row") rows += 1;
    else if (item.role === "attachment") attachments += 1;
  }
  return {
    pages,
    collections,
    rows,
    properties: named(properties),
    propertyValues: named(propertyValues),
    relationEdges: named(relationEdges),
    attachments,
    internalLinks: links,
  };
}

export function missingFromInventory(bytes: Uint8Array | undefined, seen: ReadonlySet<string>): MissingItem[] {
  if (bytes === undefined) return [];
  return inventoryGaps(readInventory(bytes), seen);
}

interface LoadedDatabase {
  readonly archived: number;
  readonly pages: readonly NotionBuilt[];
  readonly sources: readonly RawSource[];
}

async function loadDatabase(client: NotionClient, item: unknown, seen: Set<string>): Promise<LoadedDatabase | null> {
  const stub = recordOf(item);
  if (stub === null) throw new Error("Notion returned an unexpected database");
  const id = requiredId(stub.id, "Notion returned an unexpected database");
  const full = recordOf(await client.readObject(`/v1/databases/${encodeURIComponent(id)}`));
  if (full === null) throw new Error("Notion returned an unexpected database");
  seen.add(id);
  const dataSources = records(full.data_sources);
  for (const source of dataSources) {
    const sourceId = optionalId(source.id);
    if (sourceId !== null) seen.add(sourceId);
  }
  if (full.archived === true || full.in_trash === true) return { archived: 1, pages: [], sources: [] };
  const created = requiredTime(full.created_time);
  const updated = requiredTime(full.last_edited_time);
  const title = plainTitle(full.title);
  const parent = parentHint(full);
  const piece = textPiece(plainTitle(full.description));
  if (dataSources.length <= 1) {
    return {
      archived: 0,
      pages: [],
      sources: [
        {
          id,
          title,
          created,
          updated,
          parentSourceId: parent.pageId,
          parentBlockId: parent.blockId,
          queryPath: `/v1/databases/${encodeURIComponent(id)}/query`,
          properties: recordOf(full.properties) ?? {},
          piece,
        },
      ],
    };
  }
  const childIds: string[] = [];
  const sources: RawSource[] = [];
  for (const source of dataSources) {
    const sourceId = requiredId(source.id, "Notion returned an unexpected database");
    childIds.push(sourceId);
    const loaded = recordOf(await client.readObject(`/v1/data_sources/${encodeURIComponent(sourceId)}`));
    if (loaded === null) throw new Error("Notion returned an unexpected database");
    const sourceTitle = labelOf(source, loaded, title);
    sources.push({
      id: sourceId,
      title: sourceTitle,
      created,
      updated,
      parentSourceId: id,
      parentBlockId: null,
      queryPath: `/v1/data_sources/${encodeURIComponent(sourceId)}/query`,
      properties: recordOf(loaded.properties) ?? {},
      piece: textPiece(plainTitle(loaded.description)),
    });
  }
  return {
    archived: 0,
    pages: [
      {
        sourceId: id,
        kind: "page",
        title,
        created,
        updated,
        piece,
        attachments: [],
        props: {},
        schema: null,
        views: null,
        childIds,
        row: false,
        parentSourceId: parent.pageId,
        parentBlockId: parent.blockId,
        position: "a0",
      },
    ],
    sources,
  };
}

function collectionOf(source: RawSource, mapped: MappedSource | undefined): NotionBuilt {
  const fields = mapped?.fields ?? [];
  return {
    sourceId: source.id,
    kind: "collection",
    title: source.title,
    created: source.created,
    updated: source.updated,
    piece: source.piece,
    attachments: [],
    props: {},
    schema: schemaOf(fields),
    views: mapped?.views ?? [{ id: "table", name: "Table", type: "table" }],
    childIds: [],
    row: false,
    parentSourceId: source.parentSourceId,
    parentBlockId: source.parentBlockId,
    position: "a0",
  };
}

async function buildRow(
  page: NotionPage,
  parent: string,
  fields: readonly MappedField[],
  index: number,
  options: ReadDatabasesOptions,
  failures: AttachmentFailure[],
  externalFiles: ExternalFile[],
  blockSkips: Map<string, number>,
): Promise<NotionBuilt> {
  const rendered = await options.renderBody(page.id);
  const pageName = bound(page.title, 512, "Untitled");
  for (const failure of rendered.failures) {
    failures.push({ page: pageName, name: bound(failure.name, 1024, "file"), reason: bound(failure.reason, 500, "download failed") });
  }
  for (const file of rendered.externalFiles) {
    const url = bound(file.url, 2000, "");
    if (url.length > 0) externalFiles.push({ page: pageName, url });
  }
  for (const [type, count] of rendered.skipped) blockSkips.set(type, (blockSkips.get(type) ?? 0) + count);
  const props: Record<string, unknown> = {};
  const attachments = [...rendered.attachments];
  let title = page.title;
  for (const field of fields) {
    const property = propertyById(page.properties, field.notionId, field.notionType);
    const paged = property !== null && property.has_more === true ? await options.client.pageProperty(page.id, field.notionId) : null;
    const read = readProperty(field, property, paged, options.titles);
    if (field.notionType === "title" && read.title !== null) title = read.title;
    if (field.notionType === "files") {
      const stored = await storeFiles(page.id, field, read.hosted, options, failures, pageName);
      if (stored.length > 0) props[field.key] = stored.map((file) => file.id);
      for (const file of stored) attachments.push({ name: file.name });
      for (const url of read.external) {
        const bounded = bound(url, 2000, "");
        if (bounded.length > 0) externalFiles.push({ page: pageName, url: bounded });
      }
      continue;
    }
    if (read.include) props[field.key] = read.value;
  }
  options.titles.set(page.id, title);
  return {
    sourceId: page.id,
    kind: "page",
    title,
    created: page.created,
    updated: page.updated,
    piece: rendered.piece,
    attachments,
    props,
    schema: null,
    views: null,
    childIds: rendered.childIds,
    row: true,
    parentSourceId: parent,
    parentBlockId: null,
    position: `a${String(index)}`,
  };
}

async function storeFiles(
  pageId: string,
  field: MappedField,
  files: readonly HostedPropertyFile[],
  options: ReadDatabasesOptions,
  failures: AttachmentFailure[],
  pageName: string,
): Promise<{ readonly id: string; readonly name: string }[]> {
  const stored: { id: string; name: string }[] = [];
  let refreshed = false;
  let fresh: readonly HostedPropertyFile[] | null = null;
  for (const file of files) {
    let current = file;
    const expired = current.expiry !== null && Date.parse(current.expiry) <= options.nowMs;
    if (expired) {
      fresh ??= await refreshFiles(options.client, pageId, field);
      refreshed = true;
      const next = fresh.find((item) => item.name === file.name) ?? null;
      if (next === null) {
        failures.push({ page: pageName, name: bound(file.name, 1024, "file"), reason: "file link expired" });
        continue;
      }
      current = next;
    }
    let downloaded = await downloadFile(current.url, options.fetchImpl);
    if (!downloaded.ok && !refreshed) {
      fresh = await refreshFiles(options.client, pageId, field);
      refreshed = true;
      const next = fresh.find((item) => item.name === file.name);
      if (next !== undefined) {
        current = next;
        downloaded = await downloadFile(current.url, options.fetchImpl);
      }
    }
    if (!downloaded.ok) {
      failures.push({
        page: pageName,
        name: bound(current.name, 1024, "file"),
        reason: `download failed (${String(downloaded.status)})`,
      });
      continue;
    }
    if (options.dryRun) {
      stored.push({ id: "0".repeat(64), name: current.name });
      continue;
    }
    try {
      stored.push({ id: await options.storeFile(current.name, downloaded.type, downloaded.bytes), name: current.name });
    } catch (error) {
      const reason = error instanceof Error ? error.message : "download failed";
      failures.push({ page: pageName, name: bound(current.name, 1024, "file"), reason: bound(reason, 500, "download failed") });
    }
  }
  return stored;
}

async function refreshFiles(client: NotionClient, pageId: string, field: MappedField): Promise<readonly HostedPropertyFile[]> {
  const payload = recordOf(await client.readObject(`/v1/pages/${encodeURIComponent(notionId(pageId))}`));
  const property = payload === null ? null : propertyById(recordOf(payload.properties) ?? {}, field.notionId, field.notionType);
  return readProperty(field, property, null, new Map()).hosted;
}

function propertyById(properties: Record<string, unknown>, id: string, type: string): Record<string, unknown> | null {
  for (const value of Object.values(properties)) {
    const record = recordOf(value);
    if (record !== null && asString(record.id) === id) return record;
  }
  if (type !== "title") return null;
  for (const value of Object.values(properties)) {
    const record = recordOf(value);
    if (record !== null && record.type === "title") return record;
  }
  return null;
}

function skippedOf(fields: readonly MappedField[], collections: number): SkippedItem[] {
  const counts = new Map<string, number>();
  for (const field of fields) {
    if (field.skip === null) continue;
    counts.set(field.skip, (counts.get(field.skip) ?? 0) + 1);
  }
  const items: SkippedItem[] = [...counts.entries()]
    .sort((left, right) => left[0].localeCompare(right[0]))
    .map(([rule, count]) => ({ rule, count, role: "other" as const }));
  if (collections > 0) items.push({ rule: "views must be made again", count: collections, role: "other" });
  return items;
}

function addValues(totals: Map<string, number>, schema: Record<string, unknown> | null, props: Record<string, unknown>): void {
  for (const [key, value] of Object.entries(props)) {
    const field = schema === null ? null : recordOf(schema[key]);
    if (field?.type === "snapshot") {
      add(totals, fieldName(field, key));
      continue;
    }
    if (!present(value)) continue;
    add(totals, fieldName(field, key));
  }
}

function addEdges(
  edges: Map<string, number>,
  reverse: Map<string, Set<string>>,
  schema: Record<string, unknown> | null,
  schemaById: ReadonlyMap<string, Record<string, unknown>>,
  props: Record<string, unknown>,
): void {
  if (schema === null) return;
  for (const [key, value] of Object.entries(schema)) {
    const field = recordOf(value);
    if (field === null || field.type !== "relation" || field.owner === false) continue;
    const listed = props[key];
    if (!Array.isArray(listed)) continue;
    const ids = listed.filter((item): item is string => typeof item === "string");
    if (ids.length === 0) continue;
    edges.set(fieldName(field, key), (edges.get(fieldName(field, key)) ?? 0) + ids.length);
    if (typeof field.paired !== "string" || typeof field.collection !== "string") continue;
    const pairedField = recordOf(schemaById.get(field.collection)?.[field.paired]);
    const pairedName = fieldName(pairedField, field.paired);
    const seen = new Set<string>();
    for (const id of ids) {
      if (seen.has(id)) continue;
      seen.add(id);
      const names = reverse.get(id) ?? new Set<string>();
      names.add(pairedName);
      reverse.set(id, names);
    }
  }
}

function fieldName(field: Record<string, unknown> | null, key: string): string {
  const name = field?.name;
  return typeof name === "string" && name.length > 0 ? name : key;
}

function present(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return value.length > 0;
  if (typeof value === "number" || typeof value === "boolean") return true;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "object") return Object.keys(value).length > 0;
  return false;
}

function add(totals: Map<string, number>, name: string): void {
  totals.set(name, (totals.get(name) ?? 0) + 1);
}

function named(totals: ReadonlyMap<string, number>): NamedCount[] {
  return [...totals.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((left, right) => left.name.localeCompare(right.name));
}

function parentHint(record: Record<string, unknown>): { readonly pageId: string | null; readonly blockId: string | null } {
  const parent = recordOf(record.parent);
  if (parent === null) return { pageId: null, blockId: null };
  const type = asString(parent.type);
  if (type === "page_id") return { pageId: optionalId(parent.page_id), blockId: null };
  if (type === "block_id") return { pageId: null, blockId: optionalId(parent.block_id) };
  return { pageId: null, blockId: null };
}

function records(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const record = recordOf(item);
    return record === null ? [] : [record];
  });
}

function labelOf(source: Record<string, unknown>, loaded: Record<string, unknown>, fallback: string): string {
  const fromName = asString(source.name).trim();
  if (fromName.length > 0) return fromName;
  const fromTitle = plainTitle(loaded.title);
  return fromTitle.length === 0 ? fallback : fromTitle;
}

function plainTitle(value: unknown): string {
  if (!Array.isArray(value)) return "";
  let text = "";
  for (const item of value) {
    const record = recordOf(item);
    if (record !== null) text += asString(record.plain_text);
  }
  return text.trim();
}

function textPiece(words: string): TextPiece {
  return { markdown: words.length === 0 ? "" : escapePlain(words), words };
}

function requiredId(value: unknown, message: string): string {
  try {
    return notionId(asString(value));
  } catch (error) {
    throw new Error(message, { cause: error });
  }
}

function optionalId(value: unknown): string | null {
  try {
    return notionId(asString(value));
  } catch {
    return null;
  }
}

function requiredTime(value: unknown): string {
  const text = asString(value);
  if (!TIMESTAMP.test(text)) throw new Error("Notion returned an unexpected database");
  return text;
}

function bound(value: string, max: number, fallback: string): string {
  const flat = value.replace(/\s+/g, " ").trim();
  const text = flat.length === 0 ? fallback : flat;
  return text.length > max ? text.slice(0, max) : text;
}

