import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { openDatabase } from "../../../db/database.js";
import { DATABASE_FILENAME } from "../../../daemon/paths.js";
import { storeStream } from "../../../media/store.js";
import { BODY_LIMIT_BYTES } from "../../limits.js";
import type {
  AttachmentFailure,
  ConvertedDocument,
  DocumentImportReader,
  ExternalFile,
  SkippedItem,
} from "../types.js";
import { renderBlocks, type HostedLoad, type RenderBag, type RenderContext } from "./blocks.js";
import { createNotionClient, type NotionBlock, type NotionClient, type NotionPage } from "./client.js";
import { missingFromInventory, notionCounts, readNotionDatabases, type NotionBuilt, type RenderedBody } from "./databases.js";
import { downloadFile, loadHostedFile, type HostedFileLink } from "./files.js";
import { packPieces, type TextPiece } from "./split.js";

interface LoadNotionOptions {
  readonly label: string;
  readonly dataDir: string;
  readonly secret?: string;
  readonly origin?: string;
  readonly fetch?: typeof fetch;
  readonly clock?: { now(): number; sleep(ms: number): Promise<void> };
  readonly client?: NotionClient;
  readonly now?: string;
  readonly bodyLimit?: number;
  readonly dryRun?: boolean;
  readonly storeFile?: (name: string, type: string, bytes: Uint8Array) => Promise<string>;
  readonly inventory?: Uint8Array;
}

export async function loadNotionReader(options: LoadNotionOptions): Promise<DocumentImportReader> {
  const client =
    options.client ??
    createNotionClient({
      secret: options.secret ?? "",
      ...(options.origin === undefined ? {} : { origin: options.origin }),
      ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
      ...(options.clock === undefined ? {} : { clock: options.clock }),
    });
  const nowMs = clockMs(options.now);
  const nowText = options.now ?? new Date(nowMs).toISOString();
  const limit = options.bodyLimit ?? BODY_LIMIT_BYTES;
  const fetchImpl = options.fetch ?? fetch;
  const held: { database: DatabaseSync | null } = { database: null };

  const store = async (name: string, type: string, bytes: Uint8Array): Promise<string> => {
    if (options.storeFile !== undefined) return options.storeFile(name, type, bytes);
    held.database ??= openDatabase(join(options.dataDir, DATABASE_FILENAME));
    const stored = await storeStream({
      db: held.database,
      dataDir: options.dataDir,
      body: oneChunk(bytes),
      name: mediaName(name),
      type: mediaType(type),
      now: nowText,
    });
    return stored.id;
  };

  try {
    return await readPages(options.label, client, store, fetchImpl, nowMs, limit, options.dryRun === true, options.inventory);
  } finally {
    held.database?.close();
  }
}

async function readPages(
  label: string,
  client: NotionClient,
  store: (name: string, type: string, bytes: Uint8Array) => Promise<string>,
  fetchImpl: typeof fetch,
  nowMs: number,
  limit: number,
  dryRun: boolean,
  inventory: Uint8Array | undefined,
): Promise<DocumentImportReader> {
  const found = await client.searchPages();
  const titles = new Map<string, string>();
  for (const page of found) if (!page.archived) titles.set(page.id, page.title);
  const owners = new Map<string, string>();
  const childCache = new Map<string, readonly NotionBlock[]>();
  const children = async (id: string): Promise<readonly NotionBlock[]> => {
    const hit = childCache.get(id);
    if (hit !== undefined) return hit;
    const list = await client.children(id);
    childCache.set(id, list);
    return list;
  };
  const visiting = new Set<string>();
  const failures: AttachmentFailure[] = [];
  const externalFiles: ExternalFile[] = [];
  const skippedTypes = new Map<string, number>();
  const renderBody = (id: string): Promise<RenderedBody> => renderBodyOf(id, titles, children, visiting, owners, client, store, fetchImpl, nowMs, dryRun);
  const databases = await readNotionDatabases({ client, titles, renderBody, storeFile: store, fetchImpl, nowMs, dryRun });
  failures.push(...databases.failures);
  externalFiles.push(...databases.externalFiles);
  for (const [type, count] of databases.blockSkips) skippedTypes.set(type, (skippedTypes.get(type) ?? 0) + count);

  const importedDatabases = new Set(databases.built.filter((item) => item.kind === "collection").map((item) => item.sourceId));
  const pages: NotionPage[] = [];
  let archived = databases.archived;
  let databaseRows = 0;
  for (const page of found) {
    if (page.archived) {
      archived += 1;
      continue;
    }
    if (page.parent.type === "database") {
      if (!importedDatabases.has(page.parent.id)) databaseRows += 1;
      continue;
    }
    pages.push(page);
  }

  const built: NotionBuilt[] = [];
  for (const page of pages) {
    const bag = bagFor(page.id, owners);
    const ctx: RenderContext = {
      titles,
      children,
      visiting,
      loadHosted: (block, file) => loadOne(block, file, client, store, fetchImpl, nowMs, dryRun),
    };
    const piece = await renderBlocks(await children(page.id), ctx, bag);
    absorb(page.title, bag, failures, externalFiles, skippedTypes);
    built.push(pageBuilt(page, piece, bag));
  }
  built.push(...databases.built);

  const known = new Set(built.map((item) => item.sourceId));
  const fromSearch = new Set(pages.map((page) => page.id));
  for (const item of built) {
    if (fromSearch.has(item.sourceId)) {
      const page = pageById(found, item.sourceId);
      if (page !== undefined) item.parentSourceId = parentOf(page, owners, known);
    } else if (item.parentBlockId !== null) {
      const owner = owners.get(item.parentBlockId);
      if (owner !== undefined && known.has(owner)) item.parentSourceId = owner;
    }
    if (item.parentSourceId !== null && !known.has(item.parentSourceId)) item.parentSourceId = null;
  }

  const childOrder = new Map(built.map((item) => [item.sourceId, item.childIds]));
  const searchIndex = new Map(pages.map((page, index) => [page.id, index]));
  for (const [index, item] of databases.built.entries()) {
    if (!item.row) searchIndex.set(item.sourceId, pages.length + index);
  }
  const groups = new Map<string | null, NotionBuilt[]>();
  for (const item of built) {
    if (item.row) continue;
    const list = groups.get(item.parentSourceId) ?? [];
    list.push(item);
    groups.set(item.parentSourceId, list);
  }
  for (const [parent, list] of groups) assignPositions(parent, list, childOrder, searchIndex);

  const documents: ConvertedDocument[] = [];
  for (const item of built) documents.push(...documentsOf(item, limit));
  const seen = new Set<string>([...found.map((page) => page.id), ...databases.seenIds]);
  const missing = missingFromInventory(inventory, seen);
  const skipped = [...skippedItems(archived, databaseRows, skippedTypes), ...databases.skipped];
  const counts = notionCounts(documents, missing);

  return {
    kind: "notion",
    label,
    ownerConfirmed: true,
    sourceCounts: () => counts,
    skipped: () => skipped,
    missing: () => missing,
    attachmentFailures: () => failures,
    externalFiles: () => externalFiles,
    brokenTargets: () => [],
    documents: () => documents,
  };
}

function pageBuilt(page: NotionPage, piece: TextPiece, bag: RenderBag): NotionBuilt {
  return {
    sourceId: page.id,
    kind: "page",
    title: page.title,
    created: page.created,
    updated: page.updated,
    piece,
    attachments: bag.attachments,
    props: {},
    schema: null,
    views: null,
    childIds: bag.childPageIds,
    row: false,
    parentSourceId: null,
    parentBlockId: null,
    position: "a0",
  };
}

async function renderBodyOf(
  id: string,
  titles: Map<string, string>,
  children: (id: string) => Promise<readonly NotionBlock[]>,
  visiting: Set<string>,
  owners: Map<string, string>,
  client: NotionClient,
  store: (name: string, type: string, bytes: Uint8Array) => Promise<string>,
  fetchImpl: typeof fetch,
  nowMs: number,
  dryRun: boolean,
): Promise<RenderedBody> {
  const bag = bagFor(id, owners);
  const ctx: RenderContext = {
    titles,
    children,
    visiting,
    loadHosted: (block, file) => loadOne(block, file, client, store, fetchImpl, nowMs, dryRun),
  };
  const piece = await renderBlocks(await children(id), ctx, bag);
  return {
    piece,
    attachments: bag.attachments,
    childIds: bag.childPageIds,
    externalFiles: bag.externalFiles,
    failures: bag.failures,
    skipped: bag.skipped,
  };
}

function pageById(pages: readonly NotionPage[], id: string): NotionPage | undefined {
  return pages.find((page) => page.id === id);
}

async function loadOne(
  block: NotionBlock,
  file: HostedFileLink,
  client: NotionClient,
  store: (name: string, type: string, bytes: Uint8Array) => Promise<string>,
  fetchImpl: typeof fetch,
  nowMs: number,
  dryRun: boolean,
): Promise<HostedLoad> {
  const loaded = await loadHostedFile({
    blockId: block.id,
    link: file,
    now: nowMs,
    readBlock: (id) => client.block(id),
    download: (url) => downloadFile(url, fetchImpl),
  });
  if (loaded.kind === "failed") return loaded;
  if (dryRun) return { kind: "file", id: "0".repeat(64), name: loaded.name };
  try {
    const id = await store(loaded.name, loaded.type, loaded.bytes);
    return { kind: "file", id, name: loaded.name };
  } catch (error) {
    const reason = error instanceof Error ? error.message : "download failed";
    return { kind: "failed", name: loaded.name, reason: bounded(reason, 500, "download failed") };
  }
}

function documentsOf(item: NotionBuilt, limit: number): ConvertedDocument[] {
  if (item.kind === "collection") {
    return [
      {
        sourceId: item.sourceId,
        kind: "collection",
        parentSourceId: item.parentSourceId,
        position: item.position,
        title: item.title,
        body: item.piece.markdown,
        created: item.created,
        updated: item.updated,
        sourcePlain: item.piece.words,
        props: item.props,
        ...(item.schema === null ? {} : { schema: item.schema }),
        ...(item.views === null ? {} : { views: item.views }),
      },
    ];
  }
  const packed = packPieces([item.piece], limit);
  const parts = packed.length === 0 ? [{ markdown: "", words: "" }] : packed;
  return parts.map((part, index) => {
    const number = index + 1;
    const first = index === 0;
    return {
      sourceId: first ? item.sourceId : `${item.sourceId}:part:${String(number)}`,
      kind: "page",
      parentSourceId: item.parentSourceId,
      position: first ? item.position : `${item.position}/${String(number)}`,
      title: first ? item.title : `${item.title} (${String(number)})`,
      body: part.markdown,
      created: item.created,
      updated: item.updated,
      sourcePlain: part.words,
      ...(first ? { props: item.props } : { props: {} }),
      ...(first && item.attachments.length > 0 ? { attachments: item.attachments } : {}),
    };
  });
}

function parentOf(page: NotionPage, owners: ReadonlyMap<string, string>, imported: ReadonlySet<string>): string | null {
  if (page.parent.type === "page") return imported.has(page.parent.id) ? page.parent.id : null;
  if (page.parent.type === "block") {
    const owner = owners.get(page.parent.id);
    if (owner === undefined || owner === page.id || !imported.has(owner)) return null;
    return owner;
  }
  return null;
}

function assignPositions(
  parent: string | null,
  list: readonly NotionBuilt[],
  childOrder: ReadonlyMap<string, readonly string[]>,
  searchIndex: ReadonlyMap<string, number>,
): void {
  const preferred = parent === null ? [] : (childOrder.get(parent) ?? []);
  const rank = new Map(preferred.map((id, index) => [id, index]));
  const ordered = [...list].sort((left, right) => {
    const leftRank = rank.get(left.sourceId);
    const rightRank = rank.get(right.sourceId);
    if (leftRank !== undefined && rightRank !== undefined) return leftRank - rightRank;
    if (leftRank !== undefined) return -1;
    if (rightRank !== undefined) return 1;
    return (searchIndex.get(left.sourceId) ?? 0) - (searchIndex.get(right.sourceId) ?? 0);
  });
  for (let index = 0; index < ordered.length; index += 1) {
    const item = ordered[index];
    if (item !== undefined) item.position = `a${String(index)}`;
  }
}

function bagFor(pageId: string, owners: Map<string, string>): RenderBag {
  return {
    attachments: [],
    externalFiles: [],
    failures: [],
    childPageIds: [],
    skipped: new Map(),
    claim: (blockId) => {
      if (!owners.has(blockId)) owners.set(blockId, pageId);
    },
  };
}

function absorb(
  title: string,
  bag: RenderBag,
  failures: AttachmentFailure[],
  externalFiles: ExternalFile[],
  skippedTypes: Map<string, number>,
): void {
  const page = bounded(title, 512, "Untitled");
  for (const failure of bag.failures) {
    failures.push({
      page,
      name: bounded(failure.name, 1024, "file"),
      reason: bounded(failure.reason, 500, "download failed"),
    });
  }
  for (const file of bag.externalFiles) {
    const url = bounded(file.url, 2000, "");
    if (url.length > 0) externalFiles.push({ page, url });
  }
  for (const [type, count] of bag.skipped) skippedTypes.set(type, (skippedTypes.get(type) ?? 0) + count);
}

function skippedItems(archived: number, databaseRows: number, types: ReadonlyMap<string, number>): SkippedItem[] {
  const items: SkippedItem[] = [];
  if (archived > 0) items.push({ rule: "archived", count: archived, role: "other" });
  if (databaseRows > 0) items.push({ rule: "database row", count: databaseRows, role: "other" });
  const names = [...types.keys()].sort();
  for (const type of names) {
    const count = types.get(type) ?? 0;
    if (count > 0) items.push({ rule: `unsupported block: ${type}`, count, type, role: "other" });
  }
  items.push({ rule: "comments", count: 0, role: "other" });
  return items;
}

function oneChunk(bytes: Uint8Array): AsyncIterable<Uint8Array> {
  return {
    [Symbol.asyncIterator](): AsyncIterator<Uint8Array> {
      let sent = false;
      return {
        next(): Promise<IteratorResult<Uint8Array>> {
          if (sent) return Promise.resolve({ done: true, value: undefined });
          sent = true;
          return Promise.resolve({ done: false, value: bytes });
        },
      };
    },
  };
}

function clockMs(now: string | undefined): number {
  if (now === undefined) return Date.now();
  const parsed = Date.parse(now);
  return Number.isNaN(parsed) ? Date.now() : parsed;
}

function mediaName(value: string): string {
  const cleaned = visible(value);
  return cleaned.length === 0 ? "file" : cleaned;
}

function mediaType(value: string): string {
  const type = visible(value.split(";")[0] ?? "");
  if (type.length === 0 || type.length > 200) return "application/octet-stream";
  return type;
}

function visible(value: string): string {
  let out = "";
  for (const char of value.trim()) {
    const code = char.codePointAt(0);
    if (code === undefined || code < 32 || code === 127) continue;
    out += char;
  }
  return out.length > 200 ? out.slice(0, 200) : out;
}

function bounded(value: string, max: number, fallback: string): string {
  const flat = value.replace(/\s+/g, " ").trim();
  const text = flat.length === 0 ? fallback : flat;
  return text.length > max ? text.slice(0, max) : text;
}
