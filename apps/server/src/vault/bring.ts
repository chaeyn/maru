import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, relative, sep } from "node:path";
import { OWNER_FILE } from "./memory.js";
import { isSkippedSegment } from "./vault.js";

export interface BringResult {
  readonly copied: readonly string[];
  readonly renamed: readonly string[];
  readonly unchanged: number;
}

export function overlaps(a: string, b: string): boolean {
  const from = relative(a, b);
  const back = relative(b, a);
  return !from.startsWith("..") || !back.startsWith("..");
}

export async function bringNotes(from: string, to: string): Promise<BringResult> {
  const copied: string[] = [];
  const renamed: string[] = [];
  let unchanged = 0;
  const label = basename(from);
  for (const path of await listFiles(from, "")) {
    const bytes = await readFile(join(from, ...path.split("/")));
    const outcome = await place(to, path, bytes, label);
    if (outcome.kind === "same") unchanged += 1;
    else if (outcome.kind === "copied") copied.push(outcome.path);
    else renamed.push(outcome.path);
  }
  return { copied, renamed, unchanged };
}

type Placed = { readonly kind: "same" } | { readonly kind: "copied" | "renamed"; readonly path: string };

async function place(to: string, path: string, bytes: Buffer, label: string): Promise<Placed> {
  const existing = await readFile(join(to, ...path.split("/"))).catch(() => null);
  if (existing === null) return write(to, path, bytes, "copied");
  if (existing.equals(bytes)) return { kind: "same" };
  if (basename(path) === OWNER_FILE) return { kind: "same" };
  const extension = extname(path);
  const stem = path.slice(0, path.length - extension.length);
  for (let index = 1; ; index += 1) {
    const tag = index === 1 ? `from ${label}` : `from ${label} ${String(index)}`;
    const candidate = `${stem} (${tag})${extension}`;
    const found = await readFile(join(to, ...candidate.split("/"))).catch(() => null);
    if (found === null) return write(to, candidate, bytes, "renamed");
    if (found.equals(bytes)) return { kind: "same" };
  }
}

async function write(to: string, path: string, bytes: Buffer, kind: "copied" | "renamed"): Promise<Placed> {
  const target = join(to, ...path.split("/"));
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, bytes, { flag: "wx" });
  return { kind, path };
}

async function listFiles(root: string, folder: string): Promise<string[]> {
  const entries = await readdir(join(root, ...folder.split("/").filter((part) => part.length > 0)), { withFileTypes: true }).catch(() => []);
  const out: string[] = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const path = folder.length === 0 ? entry.name : `${folder}/${entry.name}`;
    if (entry.isDirectory()) {
      if (!isSkippedSegment(entry.name)) out.push(...(await listFiles(root, path)));
    } else if (entry.isFile() && (entry.name === OWNER_FILE || (!isSkippedSegment(entry.name) && entry.name.toLowerCase().endsWith(".md")))) {
      out.push(path.split(sep).join("/"));
    }
  }
  return out;
}
