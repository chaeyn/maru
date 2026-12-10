import { closeSync, mkdirSync, openSync, readdirSync, rmSync, statSync, writeSync } from "node:fs";
import { join } from "node:path";

export const SHELL_HEAD_BYTES = 15_000;
export const SHELL_TAIL_BYTES = 22_000;
export const SHELL_OUTPUT_DIR = ".shell-output";
export const SHELL_OUTPUT_KEEP_DAYS = 7;
export const SHELL_FILE_BYTES = 64 * 1024 * 1024;

const SPILL_BYTES = SHELL_HEAD_BYTES + SHELL_TAIL_BYTES;
const DAY_MS = 24 * 60 * 60 * 1000;

export class ShellOutput {
  private chunks: Buffer[] = [];
  private held = 0;
  private total = 0;
  private written = 0;
  private head = Buffer.alloc(0);
  private tail = Buffer.alloc(0);
  private fd: number | null = null;
  private path: string | null = null;

  private readonly folder: string;
  private readonly name: string;

  constructor(folder: string, name: string) {
    this.folder = folder;
    this.name = name;
  }

  add(chunk: Buffer): void {
    this.total += chunk.length;
    if (this.fd === null && this.held + chunk.length <= SPILL_BYTES) {
      this.chunks.push(chunk);
      this.held += chunk.length;
      return;
    }
    if (this.fd === null) this.spill();
    this.write(chunk);
    this.keepTail(chunk);
  }

  finish(): string {
    if (this.fd === null) return Buffer.concat(this.chunks).toString("utf8");
    closeSync(this.fd);
    this.fd = null;
    const head = this.head.subarray(0, startOfCharBefore(this.head, SHELL_HEAD_BYTES));
    const tail = this.tail.subarray(startOfChar(this.tail));
    const cut = this.total - head.length - tail.length;
    const saved = this.path === null ? "not saved" : `${this.path}${this.total > this.written ? `, first ${String(this.written)} bytes only` : ""}`;
    const marker = `\n[… ${cut.toLocaleString("en-US")} bytes cut; full output: ${saved}]\n`;
    return `${head.toString("utf8")}${marker}${tail.toString("utf8")}`;
  }

  private spill(): void {
    const dir = join(this.folder, SHELL_OUTPUT_DIR);
    try {
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      pruneOld(dir, Date.now());
      this.path = join(dir, `${this.name}.txt`);
      this.fd = openSync(this.path, "w", 0o600);
    } catch {
      this.path = null;
      this.fd = null;
    }
    const all = Buffer.concat(this.chunks);
    this.chunks = [];
    this.head = Buffer.from(all.subarray(0, SHELL_HEAD_BYTES));
    this.tail = Buffer.alloc(0);
    this.write(all);
    this.keepTail(all.subarray(SHELL_HEAD_BYTES));
  }

  private write(buffer: Buffer): void {
    if (this.fd === null || this.written >= SHELL_FILE_BYTES) return;
    const part = buffer.subarray(0, SHELL_FILE_BYTES - this.written);
    this.written += part.length;
    try {
      writeSync(this.fd, part);
    } catch {
      this.path = null;
    }
  }

  private keepTail(chunk: Buffer): void {
    if (this.head.length < SHELL_HEAD_BYTES) {
      const room = SHELL_HEAD_BYTES - this.head.length;
      this.head = Buffer.concat([this.head, chunk.subarray(0, room)]);
      chunk = chunk.subarray(room);
    }
    const joined = Buffer.concat([this.tail, chunk]);
    this.tail = Buffer.from(joined.subarray(Math.max(0, joined.length - SHELL_TAIL_BYTES)));
  }
}

function startOfChar(buffer: Buffer): number {
  let index = 0;
  while (index < 3 && index < buffer.length && ((buffer[index] ?? 0) & 0xc0) === 0x80) index += 1;
  return index;
}

function startOfCharBefore(buffer: Buffer, length: number): number {
  let end = Math.min(length, buffer.length);
  let back = 0;
  while (back < 3 && end > 0 && ((buffer[end - 1] ?? 0) & 0xc0) === 0x80) {
    end -= 1;
    back += 1;
  }
  if (end > 0 && ((buffer[end - 1] ?? 0) & 0x80) !== 0 && ((buffer[end - 1] ?? 0) & 0xc0) !== 0x80) end -= 1;
  return end;
}

function pruneOld(dir: string, now: number): void {
  try {
    for (const entry of readdirSync(dir)) {
      const file = join(dir, entry);
      if (now - statSync(file).mtimeMs > SHELL_OUTPUT_KEEP_DAYS * DAY_MS) rmSync(file, { force: true });
    }
  } catch {} // oxlint-disable-line no-empty
}
