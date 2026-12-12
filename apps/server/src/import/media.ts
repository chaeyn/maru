import { lstatSync } from "node:fs";
import { basename, isAbsolute, join, resolve } from "node:path";
import { isInsideDirectory } from "./model.js";

const INBOUND = /^media:\/\/inbound\/([^/\\?#]+)$/i;
const OUTGOING = "/api/chat/media/outgoing/";
const ASSISTANT = "/__openclaw__/assistant-media";

const MAX_REF = 2048;

const TYPES: Readonly<Record<string, string>> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  pdf: "application/pdf",
  txt: "text/plain",
  md: "text/markdown",
  json: "application/json",
  csv: "text/csv",
  zip: "application/zip",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  wav: "audio/wav",
  mp4: "video/mp4",
  mov: "video/quicktime",
};

type MediaRef =
  | { readonly kind: "inbound"; readonly id: string }
  | { readonly kind: "outgoing"; readonly session: string; readonly id: string }
  | { readonly kind: "path"; readonly path: string };

interface MediaLocation {
  readonly stateDir: string;
  readonly workspace: string;
}

export function parseMediaRef(raw: string): MediaRef | null {
  const value = raw.trim();
  if (value.length === 0 || value.length > MAX_REF) return null;
  const inbound = INBOUND.exec(value)?.[1];
  if (inbound !== undefined) {
    const id = decode(inbound);
    return id === null || !isSegment(id) ? null : { kind: "inbound", id };
  }
  if (value.startsWith(OUTGOING)) {
    const segments = value.slice(OUTGOING.length).split("/");
    if (segments.length < 2 || segments.length > 3) return null;
    const decoded = segments.map(decode);
    if (decoded.some((segment) => segment === null || !isSegment(segment))) return null;
    const [session, second, third] = decoded as string[];
    if (session === undefined || second === undefined) return null;
    if (third === undefined) return { kind: "outgoing", session, id: second };
    if (third !== "full") return null;
    return { kind: "outgoing", session, id: second };
  }
  if (value.startsWith(`${ASSISTANT}?`)) {
    const source = new URLSearchParams(value.slice(ASSISTANT.length + 1)).get("source");
    if (source === null || source === value) return null;
    const nested = parseMediaRef(source);
    if (nested !== null) return nested;
    return isPath(source) ? { kind: "path", path: source } : null;
  }
  return isPath(value) ? { kind: "path", path: value } : null;
}

export function mediaRefsIn(text: string): string[] {
  const found = new Set<string>();
  for (const pattern of REF_PATTERNS) {
    for (const match of text.matchAll(pattern)) {
      found.add(trimRef(match[1] ?? match[0]));
    }
  }
  return [...found];
}

export function mediaRefsInEntry(value: unknown): string[] {
  const found: string[] = [];
  walk(value, 0);
  return found;

  function walk(node: unknown, depth: number): void {
    if (depth > 6 || node === null || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const entry of node) walk(entry, depth + 1);
      return;
    }
    const record = node as Record<string, unknown>;
    for (const [key, entry] of Object.entries(record)) {
      if (key === "media" && Array.isArray(entry)) {
        for (const item of entry) {
          if (typeof item === "string") {
            found.push(item);
            continue;
          }
          if (item === null || typeof item !== "object") continue;
          const fields = item as Record<string, unknown>;
          for (const field of ["url", "path", "ref", "source"]) {
            const candidate = fields[field];
            if (typeof candidate === "string" && candidate.length > 0) found.push(candidate);
          }
        }
        continue;
      }
      walk(entry, depth + 1);
    }
  }
}

export function resolveMediaFile(location: MediaLocation, ref: MediaRef): string | null {
  for (const candidate of candidates(location, ref)) {
    const absolute = resolve(candidate);
    if (!isInsideDirectory(location.stateDir, absolute)) continue;
    if (!isRegularFile(absolute)) continue;
    return absolute;
  }
  return null;
}

export function mediaTypeForName(name: string): string {
  const dot = name.lastIndexOf(".");
  if (dot < 0) return "application/octet-stream";
  const extension = name.slice(dot + 1).toLowerCase();
  return TYPES[extension] ?? "application/octet-stream";
}

export function mediaName(path: string): string {
  const name = basename(path).replace(/[\r\n]/g, " ").trim();
  return name.length > 0 ? name : "file";
}

const REF_PATTERNS = [
  /(media:\/\/inbound\/[^\s"'<>()[\]{}]+)/gi,
  /(\/api\/chat\/media\/outgoing\/[^\s"'<>()[\]{}]+)/g,
  /(\/__openclaw__\/assistant-media\?[^\s"'<>]+)/g,
  /(?:^|\s)MEDIA:\s*([^\s"'<>]+)/g,
] as const;

function candidates(location: MediaLocation, ref: MediaRef): string[] {
  const state = resolve(location.stateDir);
  if (ref.kind === "inbound") return [join(state, "media", "inbound", ref.id)];
  if (ref.kind === "outgoing") {
    const base = join(state, "media", "outgoing", ref.session);
    return [join(base, ref.id), join(base, ref.id, "full")];
  }
  const path = ref.path.replace(/[\\/]+/g, "/");
  if (isAbsolute(path)) return [path];
  return [join(resolve(location.workspace), path), join(state, path)];
}

function isPath(value: string): boolean {
  if (value.length === 0 || value.includes("\0")) return false;
  const parts = value.split(/[\\/]/);
  return !parts.includes("..");
}

function isSegment(value: string): boolean {
  return value.length > 0 && value !== "." && value !== ".." && !/[/\\\0]/.test(value);
}

function decode(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

function trimRef(value: string): string {
  return value.replace(/[.,;:)\]}]+$/, "");
}

function isRegularFile(path: string): boolean {
  try {
    const info = lstatSync(path);
    return info.isFile() && !info.isSymbolicLink();
  } catch {
    return false;
  }
}
