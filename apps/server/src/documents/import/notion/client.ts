const NOTION_API_VERSION = "2022-06-28";

export const NOTION_API_ORIGIN = "https://api.notion.com";

const NOTION_REQUESTS_PER_SECOND = 3;

const WINDOW_MS = 1000;
const MAX_ATTEMPTS = 8;
const NETWORK_RETRY_MS = 250;
const MAX_RETRY_AFTER_MS = 120_000;
const PAGE_SIZE = 100;

const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

export interface NotionBlock {
  readonly id: string;
  readonly type: string;
  readonly hasChildren: boolean;
  readonly data: Record<string, unknown>;
}

export type PageParent =
  | { readonly type: "workspace" }
  | { readonly type: "page"; readonly id: string }
  | { readonly type: "database"; readonly id: string }
  | { readonly type: "block"; readonly id: string }
  | { readonly type: "other" };

export interface NotionPage {
  readonly id: string;
  readonly created: string;
  readonly updated: string;
  readonly archived: boolean;
  readonly parent: PageParent;
  readonly title: string;
  readonly properties: Record<string, unknown>;
}

export interface NotionClient {
  searchPages(): Promise<NotionPage[]>;
  searchDatabases(): Promise<unknown[]>;
  readObject(path: string): Promise<unknown>;
  queryRows(path: string): Promise<NotionPage[]>;
  pageProperty(pageId: string, propertyId: string): Promise<unknown[]>;
  children(id: string): Promise<NotionBlock[]>;
  block(id: string): Promise<NotionBlock>;
}

interface NotionClientOptions {
  readonly secret: string;
  readonly origin?: string;
  readonly fetch?: typeof fetch;
  readonly clock?: Clock;
}

const systemClock: Clock = {
  now: () => performance.now(),
  sleep: async (ms) => {
    const end = performance.now() + ms;
    while (performance.now() < end) {
      await new Promise((resolve) => {
        setTimeout(resolve, end - performance.now());
      });
    }
  },
};

export function notionId(value: string): string {
  const hex = value.replace(/-/g, "").toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(hex)) throw new Error("Notion returned an unexpected id");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function recordOf(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function asRecord(value: unknown, message: string): Record<string, unknown> {
  const record = recordOf(value);
  if (record === null) throw new Error(message);
  return record;
}

export function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asArray(value: unknown, message: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(message);
  return value;
}

export function createNotionClient(options: NotionClientOptions): NotionClient {
  const secret = options.secret;
  const origin = (options.origin ?? NOTION_API_ORIGIN).replace(/\/$/, "");
  const fetchImpl = options.fetch ?? fetch;
  const clock = options.clock ?? systemClock;
  const recent: number[] = [];

  async function take(): Promise<void> {
    for (;;) {
      const now = clock.now();
      while (recent.length > 0) {
        const oldest = recent[0];
        if (oldest === undefined || now - oldest < WINDOW_MS) break;
        recent.shift();
      }
      if (recent.length < NOTION_REQUESTS_PER_SECOND) {
        recent.push(clock.now());
        return;
      }
      const oldest = recent[0];
      const wait = oldest === undefined ? 0 : oldest + WINDOW_MS - clock.now();
      if (wait <= 0) continue;
      await sleepFor(clock, wait);
    }
  }

  async function request(path: string, method: string, body?: string): Promise<unknown> {
    const url = `${origin}${path}`;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      await take();
      let response: Response;
      try {
        response = await fetchImpl(url, {
          method,
          redirect: "manual",
          headers: {
            authorization: `Bearer ${secret}`,
            "notion-version": NOTION_API_VERSION,
            accept: "application/json",
            ...(body === undefined ? {} : { "content-type": "application/json" }),
          },
          ...(body === undefined ? {} : { body }),
        });
      } catch (error) {
        if (attempt < MAX_ATTEMPTS && transientNetworkError(error)) {
          await sleepFor(clock, NETWORK_RETRY_MS * attempt);
          continue;
        }
        const message = error instanceof Error ? error.message : "Notion request failed";
        throw new Error(scrub(message, secret), { cause: error });
      }
      if (response.status >= 300 && response.status < 400) throw new Error("Notion redirected a request");
      if (response.status === 429 || response.status === 529) {
        if (attempt === MAX_ATTEMPTS) throw new Error("Notion answered 429 too many times");
        await sleepFor(clock, retryAfterMs(response.headers.get("retry-after")));
        continue;
      }
      if (response.status === 401 || response.status === 403) {
        throw new Error("Notion refused the integration secret");
      }
      const text = await response.text();
      if (!response.ok) {
        throw new Error(`Notion returned ${String(response.status)} ${clip(scrub(text, secret))}`.trim());
      }
      try {
        return JSON.parse(text) as unknown;
      } catch (error) {
        throw new Error("Notion returned a response that is not JSON", { cause: error });
      }
    }
    throw new Error("Notion answered 429 too many times");
  }

  async function postList(path: string, base: Record<string, unknown>, message: string): Promise<unknown[]> {
    const items: unknown[] = [];
    let cursor: string | null = null;
    const seen = new Set<string>();
    for (;;) {
      const body: Record<string, unknown> = { ...base, page_size: PAGE_SIZE };
      if (cursor !== null) body.start_cursor = cursor;
      const payload = asRecord(await request(path, "POST", JSON.stringify(body)), message);
      items.push(...asArray(payload.results, message));
      if (payload.has_more !== true) return items;
      const next = payload.next_cursor;
      if (typeof next !== "string" || next.length === 0 || seen.has(next)) throw new Error(message);
      seen.add(next);
      cursor = next;
    }
  }

  async function collect(path: string, message: string, query: string): Promise<unknown[]> {
    const items: unknown[] = [];
    let cursor: string | null = null;
    const seen = new Set<string>();
    for (;;) {
      const suffix = cursor === null ? query : `${query}&start_cursor=${encodeURIComponent(cursor)}`;
      const payload = asRecord(await request(`${path}${suffix}`, "GET"), message);
      items.push(...asArray(payload.results, message));
      if (payload.has_more !== true) return items;
      const next = payload.next_cursor;
      if (typeof next !== "string" || next.length === 0 || seen.has(next)) throw new Error(message);
      seen.add(next);
      cursor = next;
    }
  }

  return {
    async searchPages(): Promise<NotionPage[]> {
      const items = await postList(
        "/v1/search",
        {
          filter: { property: "object", value: "page" },
          sort: { direction: "ascending", timestamp: "last_edited_time" },
        },
        "Notion returned an unexpected list",
      );
      return items.map(parsePage);
    },
    async searchDatabases(): Promise<unknown[]> {
      return postList(
        "/v1/search",
        {
          filter: { property: "object", value: "database" },
          sort: { direction: "ascending", timestamp: "last_edited_time" },
        },
        "Notion returned an unexpected list",
      );
    },
    async readObject(path: string): Promise<unknown> {
      return request(path, "GET");
    },
    async queryRows(path: string): Promise<NotionPage[]> {
      const items = await postList(path, {}, "Notion returned an unexpected list");
      return items.map(parsePage);
    },
    async pageProperty(pageId: string, propertyId: string): Promise<unknown[]> {
      return collect(
        `/v1/pages/${encodeURIComponent(notionId(pageId))}/properties/${encodeURIComponent(propertyId)}`,
        "Notion returned an unexpected list",
        `?page_size=${String(PAGE_SIZE)}`,
      );
    },
    async children(id: string): Promise<NotionBlock[]> {
      const items = await collect(
        `/v1/blocks/${encodeURIComponent(notionId(id))}/children`,
        "Notion returned an unexpected list",
        `?page_size=${String(PAGE_SIZE)}`,
      );
      return items.map(parseBlock);
    },
    async block(id: string): Promise<NotionBlock> {
      return parseBlock(await request(`/v1/blocks/${encodeURIComponent(notionId(id))}`, "GET"));
    },
  };
}

function parsePage(value: unknown): NotionPage {
  const record = asRecord(value, "Notion returned an unexpected page");
  const created = asString(record.created_time);
  const updated = asString(record.last_edited_time);
  if (!TIMESTAMP.test(created) || !TIMESTAMP.test(updated)) throw new Error("Notion returned an unexpected page");
  return {
    id: readId(record.id, "Notion returned an unexpected page"),
    created,
    updated,
    archived: record.archived === true || record.in_trash === true,
    parent: parseParent(record.parent),
    title: pageTitle(record.properties),
    properties: recordOf(record.properties) ?? {},
  };
}

function parseBlock(value: unknown): NotionBlock {
  const record = asRecord(value, "Notion returned an unexpected block");
  const type = asString(record.type);
  if (type.length === 0) throw new Error("Notion returned an unexpected block");
  return {
    id: readId(record.id, "Notion returned an unexpected block"),
    type,
    hasChildren: record.has_children === true,
    data: recordOf(record[type]) ?? {},
  };
}

function parseParent(value: unknown): PageParent {
  const record = asRecord(value, "Notion returned an unexpected page");
  const type = asString(record.type);
  if (type === "workspace") return { type: "workspace" };
  if (type === "page_id") return { type: "page", id: readId(record.page_id, "Notion returned an unexpected page") };
  if (type === "database_id") return { type: "database", id: readId(record.database_id, "Notion returned an unexpected page") };
  if (type === "data_source_id") {
    return { type: "database", id: readId(record.data_source_id, "Notion returned an unexpected page") };
  }
  if (type === "block_id") return { type: "block", id: readId(record.block_id, "Notion returned an unexpected page") };
  return { type: "other" };
}

function pageTitle(value: unknown): string {
  const properties = recordOf(value);
  if (properties === null) return "Untitled";
  for (const property of Object.values(properties)) {
    const record = recordOf(property);
    if (record === null || record.type !== "title") continue;
    const title = joinPlain(record.title).trim();
    return title.length === 0 ? "Untitled" : title;
  }
  return "Untitled";
}

function joinPlain(value: unknown): string {
  if (!Array.isArray(value)) return "";
  let text = "";
  for (const item of value) {
    const record = recordOf(item);
    if (record !== null) text += asString(record.plain_text);
  }
  return text;
}

function readId(value: unknown, message: string): string {
  try {
    return notionId(asString(value));
  } catch (error) {
    throw new Error(message, { cause: error });
  }
}

function retryAfterMs(header: string | null): number {
  if (header === null) return 1000;
  const seconds = Number(header);
  if (!Number.isInteger(seconds) || seconds < 0) return 1000;
  return Math.min(seconds * 1000, MAX_RETRY_AFTER_MS);
}

async function sleepFor(clock: Clock, wait: number): Promise<void> {
  if (wait <= 0) return;
  const before = clock.now();
  await clock.sleep(wait);
  if (clock.now() <= before) throw new Error("the clock did not advance");
}

function scrub(value: string, secret: string): string {
  if (secret.length === 0) return value;
  return value.split(secret).join("[redacted]");
}

function clip(value: string): string {
  const flat = value.replace(/\s+/g, " ").trim();
  return flat.length > 180 ? flat.slice(0, 180) : flat;
}

export function transientNetworkError(error: unknown): boolean {
  const codes = ["ECONNRESET", "EPIPE", "ECONNREFUSED", "ETIMEDOUT", "UND_ERR_SOCKET", "UND_ERR_CLOSED"];
  for (let cause: unknown = error, depth = 0; cause instanceof Error && depth < 4; depth += 1) {
    const code = (cause as { code?: unknown }).code;
    if (typeof code === "string" && codes.includes(code)) return true;
    if (cause.message === "fetch failed" || /other side closed|socket hang up/i.test(cause.message)) return true;
    cause = cause.cause;
  }
  return false;
}
