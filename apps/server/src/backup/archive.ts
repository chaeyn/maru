import { chmod, mkdir, open, realpath, symlink, writeFile, type FileHandle } from "node:fs/promises";
import { dirname, isAbsolute, posix, relative, resolve, sep } from "node:path";

const BLOCK = 512;
const NAME_LENGTH = 100;
const PREFIX_LENGTH = 155;

export type ArchiveMember =
  | { readonly kind: "directory"; readonly path: string; readonly mode: number }
  | { readonly kind: "file"; readonly path: string; readonly mode: number; readonly source: string }
  | { readonly kind: "symlink"; readonly path: string; readonly target: string };

type EntryKind = ArchiveMember["kind"];

interface Header {
  readonly path: string;
  readonly mode: number;
  readonly size: number;
  readonly kind: EntryKind;
  readonly target: string;
}

interface Overrides {
  path?: string;
  target?: string;
}

const PAX_NAME = "././@PaxHeader";
const EXTENDED_LIMIT = 1024 * 1024;

export async function writeArchive(file: string, members: readonly ArchiveMember[]): Promise<void> {
  const handle = await open(file, "w", 0o600);
  try {
    for (const member of members) {
      const stored = storedPath(member);
      if (member.kind === "directory") {
        await writeHeader(handle, { path: stored, mode: member.mode, size: 0, kind: "directory", target: "" });
        continue;
      }
      if (member.kind === "symlink") {
        if (member.target.length === 0 || member.target.includes("\0")) throw new Error("the archive link target is invalid");
        await writeHeader(handle, { path: stored, mode: 0o777, size: 0, kind: "symlink", target: member.target });
        continue;
      }
      await writeMember(handle, stored, member.mode, member.source);
    }
    await writeFull(handle, Buffer.alloc(BLOCK * 2));
  } finally {
    await handle.close();
  }
}

export async function extractArchive(
  file: string,
  stage: string,
  skip: (relativePath: string) => boolean,
): Promise<void> {
  const handle = await open(file, "r");
  const links: { readonly dest: string; readonly target: string }[] = [];
  try {
    let overrides: Overrides = {};
    for (;;) {
      const block = await readBlock(handle);
      if (block === null || isZero(block)) break;
      if (readOctal(block, 148, 8) !== unsignedSum(block)) throw new Error("the archive header is invalid");
      const flag = block[156];
      if (flag === undefined) throw new Error("the archive header is invalid");
      const size = readOctal(block, 124, 12);
      if (flag === 0x78 || flag === 0x67 || flag === 0x4c || flag === 0x4b) {
        if (size > EXTENDED_LIMIT) throw new Error("the archive header is invalid");
        const body = await readBytes(handle, size);
        await discardExact(handle, padding(size));
        if (flag === 0x78) overrides = { ...overrides, ...paxRecords(body) };
        if (flag === 0x4c) overrides = { ...overrides, path: nulTerminated(body) };
        if (flag === 0x4b) overrides = { ...overrides, target: nulTerminated(body) };
        continue;
      }
      const kind = entryKind(flag);
      const relativePath = entryPath(overrides.path ?? ustarPath(block));
      const target = overrides.target ?? fieldText(block, 157, NAME_LENGTH);
      overrides = {};
      if (relativePath === null || skip(relativePath)) {
        await discard(handle, size);
        continue;
      }
      const mode = readOctal(block, 100, 8) & 0o777;
      const dest = destinationFor(stage, relativePath);
      if (kind === "symlink") {
        if (target.length === 0) throw new Error("the archive link target is invalid");
        links.push({ dest, target });
        await discard(handle, size);
        continue;
      }
      if (kind === "directory") {
        await mkdir(dest, { recursive: true });
        await chmod(dest, mode);
        await discard(handle, size);
        continue;
      }
      await mkdir(dirname(dest), { recursive: true });
      await writeFile(dest, await readBytes(handle, size), { mode });
      await chmod(dest, mode);
      const pad = padding(size);
      if (pad > 0) await discardExact(handle, pad);
    }
  } finally {
    await handle.close();
  }
  const root = await realpath(stage);
  for (const link of links) {
    await mkdir(dirname(link.dest), { recursive: true });
    const parent = await realpath(dirname(link.dest));
    if (!inside(root, parent)) throw new Error("archive path escapes the stage");
    await symlink(link.target, link.dest);
  }
}

async function writeMember(handle: FileHandle, path: string, mode: number, source: string): Promise<void> {
  const input = await open(source, "r");
  try {
    const info = await input.stat();
    if (!info.isFile() || !Number.isSafeInteger(info.size) || info.size < 0) {
      throw new Error("archive member is not a file");
    }
    await writeHeader(handle, { path, mode, size: info.size, kind: "file", target: "" });
    let left = info.size;
    const chunk = Buffer.alloc(Math.min(left, 64 * 1024));
    while (left > 0) {
      const { bytesRead } = await input.read(chunk, 0, Math.min(chunk.length, left), null);
      if (bytesRead === 0) throw new Error("the archive read stalled");
      await writeFull(handle, chunk.subarray(0, bytesRead));
      left -= bytesRead;
    }
    const pad = padding(info.size);
    if (pad > 0) await writeFull(handle, Buffer.alloc(pad));
  } finally {
    await input.close();
  }
}

function storedPath(member: ArchiveMember): string {
  const normalized = posix.normalize(member.path);
  if (
    normalized.length === 0 ||
    normalized === "." ||
    normalized === ".." ||
    normalized.startsWith("../") ||
    posix.isAbsolute(normalized)
  ) {
    throw new Error("archive path escapes the stage");
  }
  return member.kind === "directory" ? `${normalized}/` : normalized;
}

async function writeHeader(handle: FileHandle, entry: Header): Promise<void> {
  const split = splitUstar(entry.path);
  const longTarget = Buffer.byteLength(entry.target) > NAME_LENGTH;
  if (split === null || longTarget) {
    const records = paxBody([
      ...(split === null ? [["path", entry.path] as const] : []),
      ...(longTarget ? [["linkpath", entry.target] as const] : []),
    ]);
    await writeFull(handle, ustarHeader({ name: PAX_NAME, prefix: "" }, 0o644, records.length, 0x78, ""));
    await writeFull(handle, records);
    const pad = padding(records.length);
    if (pad > 0) await writeFull(handle, Buffer.alloc(pad));
  }
  const fallback = split ?? { name: shortName(entry.path), prefix: "" };
  const target = longTarget ? "" : entry.target;
  await writeFull(handle, ustarHeader(fallback, entry.mode, entry.size, typeFlag(entry.kind), target));
}

function ustarHeader(
  split: { readonly name: string; readonly prefix: string },
  mode: number,
  size: number,
  flag: number,
  target: string,
): Buffer {
  const header = Buffer.alloc(BLOCK);
  writeField(header, 0, NAME_LENGTH, split.name);
  writeOctal(header, 100, 8, mode & 0o777);
  writeOctal(header, 108, 8, 0);
  writeOctal(header, 116, 8, 0);
  writeOctal(header, 124, 12, size);
  writeOctal(header, 136, 12, 0);
  header[156] = flag;
  writeField(header, 157, NAME_LENGTH, target);
  header[257] = 0x75;
  header[258] = 0x73;
  header[259] = 0x74;
  header[260] = 0x61;
  header[261] = 0x72;
  header[263] = 0x30;
  header[264] = 0x30;
  writeOctal(header, 329, 8, 0);
  writeOctal(header, 337, 8, 0);
  writeField(header, 345, PREFIX_LENGTH, split.prefix);
  writeChecksum(header, unsignedSum(header));
  return header;
}

function typeFlag(kind: EntryKind): number {
  if (kind === "directory") return 0x35;
  if (kind === "symlink") return 0x32;
  return 0x30;
}

function paxBody(records: readonly (readonly [string, string])[]): Buffer {
  const lines = records.map(([key, value]) => {
    const rest = ` ${key}=${value}\n`;
    const restLength = Buffer.byteLength(rest);
    let length = restLength + 1;
    while (String(length).length + restLength !== length) length += 1;
    return `${String(length)}${rest}`;
  });
  return Buffer.from(lines.join(""), "utf8");
}

function paxRecords(body: Buffer): Overrides {
  const found: Overrides = {};
  let offset = 0;
  while (offset < body.length) {
    const space = body.indexOf(0x20, offset);
    if (space < 0) break;
    const length = Number.parseInt(body.toString("utf8", offset, space), 10);
    if (!Number.isSafeInteger(length) || length <= 0 || offset + length > body.length) {
      throw new Error("the archive header is invalid");
    }
    const record = body.toString("utf8", space + 1, offset + length - 1);
    offset += length;
    const equals = record.indexOf("=");
    if (equals < 0) continue;
    const key = record.slice(0, equals);
    const value = record.slice(equals + 1);
    if (key === "path") found.path = value;
    if (key === "linkpath") found.target = value;
  }
  return found;
}

function nulTerminated(body: Buffer): string {
  const end = body.indexOf(0);
  return body.toString("utf8", 0, end < 0 ? body.length : end);
}

function shortName(path: string): string {
  const bytes = Buffer.from(path, "utf8");
  let end = Math.min(bytes.length, NAME_LENGTH);
  while (end > 0 && (bytes[end] ?? 0) >= 0x80 && (bytes[end] ?? 0) < 0xc0) end -= 1;
  return bytes.toString("utf8", 0, end);
}

function splitUstar(path: string): { readonly name: string; readonly prefix: string } | null {
  if (Buffer.byteLength(path) <= NAME_LENGTH) return { name: path, prefix: "" };
  for (let index = path.length - 1; index >= 0; index -= 1) {
    if (path[index] !== "/") continue;
    const prefix = path.slice(0, index);
    const name = path.slice(index + 1);
    if (
      prefix.length > 0 &&
      name.length > 0 &&
      Buffer.byteLength(prefix) <= PREFIX_LENGTH &&
      Buffer.byteLength(name) <= NAME_LENGTH
    ) {
      return { name, prefix };
    }
  }
  return null;
}

function writeField(buf: Buffer, offset: number, length: number, value: string): void {
  const bytes = Buffer.from(value, "utf8");
  if (bytes.length > length) throw new Error("archive path is too long");
  bytes.copy(buf, offset);
}

function writeOctal(buf: Buffer, offset: number, length: number, value: number): void {
  const digits = length - 1;
  const text = value.toString(8).padStart(digits, "0");
  if (text.length !== digits) throw new Error("archive field is too large");
  buf.write(text, offset, digits, "utf8");
  buf[offset + digits] = 0;
}

function writeChecksum(buf: Buffer, sum: number): void {
  const digits = sum.toString(8).padStart(6, "0");
  if (digits.length !== 6) throw new Error("archive checksum is too large");
  buf.write(digits, 148, 6, "utf8");
  buf[154] = 0;
  buf[155] = 0x20;
}

function unsignedSum(header: Buffer): number {
  let sum = 0;
  for (let index = 0; index < header.length; index += 1) {
    const byte = header[index];
    if (byte === undefined) throw new Error("the archive header is invalid");
    sum += index >= 148 && index < 156 ? 0x20 : byte;
  }
  return sum;
}

function readOctal(header: Buffer, offset: number, length: number): number {
  const raw = header.toString("utf8", offset, offset + length);
  const matched = /^[ \0]*([0-7]+)/.exec(raw);
  const digits = matched?.[1];
  if (digits === undefined) {
    if (raw.replaceAll("\0", "").trim().length === 0) return 0;
    throw new Error("the archive header is invalid");
  }
  const value = Number.parseInt(digits, 8);
  if (!Number.isSafeInteger(value)) throw new Error("the archive header is invalid");
  return value;
}

function entryKind(flag: number): EntryKind {
  if (flag === 0 || flag === 0x30) return "file";
  if (flag === 0x35) return "directory";
  if (flag === 0x32) return "symlink";
  throw new Error("the archive entry is not a file, a folder, or a link");
}

function ustarPath(header: Buffer): string {
  const name = fieldText(header, 0, NAME_LENGTH);
  const prefix = fieldText(header, 345, PREFIX_LENGTH);
  return prefix.length === 0 ? name : `${prefix}/${name}`;
}

function entryPath(combined: string): string | null {
  const normalized = posix.normalize(combined);
  if (normalized.length === 0 || normalized === ".") return null;
  if (normalized === ".." || normalized.startsWith("../") || posix.isAbsolute(normalized)) {
    throw new Error("archive path escapes the stage");
  }
  return normalized;
}

function fieldText(header: Buffer, offset: number, length: number): string {
  let end = offset;
  const stop = offset + length;
  while (end < stop && header[end] !== 0) end += 1;
  return header.toString("utf8", offset, end);
}

function destinationFor(stage: string, relativePath: string): string {
  const root = resolve(stage);
  const full = resolve(root, relativePath);
  if (!inside(root, full)) throw new Error("archive path escapes the stage");
  return full;
}

function inside(root: string, full: string): boolean {
  const rel = relative(root, full);
  return rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

function padding(size: number): number {
  const rest = size % BLOCK;
  return rest === 0 ? 0 : BLOCK - rest;
}

function isZero(header: Buffer): boolean {
  return header.every((byte) => byte === 0);
}

async function readBlock(handle: FileHandle): Promise<Buffer | null> {
  const buf = Buffer.alloc(BLOCK);
  let offset = 0;
  while (offset < BLOCK) {
    const { bytesRead } = await handle.read(buf, offset, BLOCK - offset, null);
    if (bytesRead === 0) {
      if (offset === 0) return null;
      throw new Error("the archive is truncated");
    }
    offset += bytesRead;
  }
  return buf;
}

async function readBytes(handle: FileHandle, size: number): Promise<Buffer> {
  const buf = Buffer.alloc(size);
  let offset = 0;
  while (offset < size) {
    const { bytesRead } = await handle.read(buf, offset, size - offset, null);
    if (bytesRead === 0) throw new Error("the archive is truncated");
    offset += bytesRead;
  }
  return buf;
}

async function discard(handle: FileHandle, size: number): Promise<void> {
  await discardExact(handle, size + padding(size));
}

async function discardExact(handle: FileHandle, size: number): Promise<void> {
  let left = size;
  const chunk = Buffer.alloc(Math.min(size, 64 * 1024));
  while (left > 0) {
    const want = Math.min(chunk.length, left);
    const { bytesRead } = await handle.read(chunk, 0, want, null);
    if (bytesRead === 0) throw new Error("the archive is truncated");
    left -= bytesRead;
  }
}

async function writeFull(handle: FileHandle, bytes: Buffer): Promise<void> {
  let offset = 0;
  while (offset < bytes.length) {
    const { bytesWritten } = await handle.write(bytes, offset, bytes.length - offset);
    if (bytesWritten === 0) throw new Error("the archive write stalled");
    offset += bytesWritten;
  }
}
