import { asString, notionId, recordOf, type NotionBlock } from "./client.js";

interface ExternalFileLink {
  readonly kind: "external";
  readonly url: string;
  readonly caption: readonly unknown[];
}

export interface HostedFileLink {
  readonly kind: "file";
  readonly url: string;
  readonly name: string;
  readonly expiry: number | null;
  readonly caption: readonly unknown[];
}

type FileLink = ExternalFileLink | HostedFileLink;

type DownloadResult =
  | { readonly ok: true; readonly bytes: Uint8Array; readonly type: string }
  | { readonly ok: false; readonly status: number };

type LoadedFile =
  | { readonly kind: "file"; readonly name: string; readonly bytes: Uint8Array; readonly type: string }
  | { readonly kind: "failed"; readonly name: string; readonly reason: string };

export function readFileLink(block: NotionBlock): FileLink | null {
  const caption = Array.isArray(block.data.caption) ? block.data.caption : [];
  const kind = asString(block.data.type);
  if (kind === "external") {
    const url = asString(recordOf(block.data.external)?.url);
    if (url.length === 0) return null;
    return { kind: "external", url, caption };
  }
  if (kind !== "file") return null;
  const file = recordOf(block.data.file);
  if (file === null) return null;
  const url = asString(file.url);
  if (url.length === 0) return null;
  return {
    kind: "file",
    url,
    name: fileName(url, caption, block.type),
    expiry: expiryMs(file.expiry_time),
    caption,
  };
}

export async function loadHostedFile(input: {
  readonly blockId: string;
  readonly link: HostedFileLink;
  readonly now: number;
  readonly readBlock: (id: string) => Promise<NotionBlock>;
  readonly download: (url: string) => Promise<DownloadResult>;
}): Promise<LoadedFile> {
  let link = input.link;
  let refreshed = false;
  if (link.expiry !== null && link.expiry <= input.now) {
    const fresh = await refresh(input.blockId, input.readBlock, link.name);
    if (fresh === null) return { kind: "failed", name: link.name, reason: "file link expired" };
    link = fresh;
    refreshed = true;
  }
  let result = await input.download(link.url);
  if (!result.ok && !refreshed) {
    const fresh = await refresh(input.blockId, input.readBlock, link.name);
    if (fresh !== null) {
      link = fresh;
      result = await input.download(link.url);
    }
  }
  if (!result.ok) return { kind: "failed", name: link.name, reason: `download failed (${String(result.status)})` };
  return { kind: "file", name: link.name, bytes: result.bytes, type: result.type };
}

export async function downloadFile(url: string, fetchImpl: typeof fetch): Promise<DownloadResult> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, status: 0 };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return { ok: false, status: 0 };
  const response = await fetchImpl(parsed.toString(), {
    method: "GET",
    redirect: "manual",
    headers: { accept: "*/*" },
  });
  if (response.status >= 300 && response.status < 400) return { ok: false, status: response.status };
  if (!response.ok) return { ok: false, status: response.status };
  return { ok: true, bytes: new Uint8Array(await response.arrayBuffer()), type: response.headers.get("content-type") ?? "" };
}

async function refresh(
  blockId: string,
  readBlock: (id: string) => Promise<NotionBlock>,
  fallbackName: string,
): Promise<HostedFileLink | null> {
  const block = await readBlock(notionId(blockId));
  const link = readFileLink(block);
  if (link === null || link.kind !== "file") return null;
  return link.name.length === 0 ? { ...link, name: fallbackName } : link;
}

function fileName(url: string, caption: readonly unknown[], type: string): string {
  const fromUrl = basename(url);
  if (fromUrl.length > 0) return fromUrl;
  const fromCaption = cleanName(captionPlain(caption));
  if (fromCaption.length > 0) return fromCaption;
  return cleanName(type).length === 0 ? "file" : cleanName(type);
}

function basename(url: string): string {
  try {
    const last = new URL(url).pathname.split("/").filter((part) => part.length > 0).at(-1) ?? "";
    return cleanName(decodeURIComponent(last));
  } catch {
    return "";
  }
}

function captionPlain(caption: readonly unknown[]): string {
  let text = "";
  for (const item of caption) {
    const record = recordOf(item);
    if (record !== null) text += asString(record.plain_text);
  }
  return text;
}

function expiryMs(value: unknown): number | null {
  if (typeof value !== "string" || value.length === 0) return null;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

function cleanName(value: string): string {
  let out = "";
  for (const char of value.trim()) {
    const code = char.codePointAt(0);
    if (code === undefined || code < 32 || code === 127) continue;
    out += char;
  }
  return out.length > 200 ? out.slice(0, 200) : out;
}
