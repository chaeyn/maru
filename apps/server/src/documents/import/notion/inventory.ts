import type { ImportRole, MissingItem } from "../types.js";
import { notionId } from "./client.js";

const NAME = /^(.*) ([0-9a-fA-F]{32})(\.[^.]*)?$/;
const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const ZIP64 = 0xffffffff;
const ZIP64_COUNT = 0xffff;

interface InventoryEntry {
  readonly sourceId: string;
  readonly title: string;
  readonly role: Extract<ImportRole, "page" | "collection">;
}

export function readInventory(bytes: Uint8Array): InventoryEntry[] {
  const eocd = findEocd(bytes);
  const entries = u16(bytes, eocd + 10);
  const size = u32(bytes, eocd + 12);
  const offset = u32(bytes, eocd + 16);
  if (entries === ZIP64_COUNT || size === ZIP64 || offset === ZIP64) {
    throw new Error("the inventory file uses ZIP64, which this importer does not read");
  }
  const found = new Map<string, InventoryEntry>();
  let cursor = offset;
  for (let index = 0; index < entries; index += 1) {
    if (u32(bytes, cursor) !== CENTRAL) throw new Error("the inventory file is not a zip archive");
    const nameLength = u16(bytes, cursor + 28);
    const extra = u16(bytes, cursor + 30);
    const comment = u16(bytes, cursor + 32);
    const start = cursor + 46;
    const end = start + nameLength;
    if (end > bytes.length) throw new Error("the inventory file is not a zip archive");
    const name = new TextDecoder().decode(bytes.subarray(start, end));
    const entry = entryOf(name);
    if (entry !== null) {
      const previous = found.get(entry.sourceId);
      if (previous === undefined || entry.role === "collection") found.set(entry.sourceId, entry);
    }
    cursor = end + extra + comment;
  }
  return [...found.values()];
}

export function inventoryGaps(entries: readonly InventoryEntry[], seen: ReadonlySet<string>): MissingItem[] {
  const missing: MissingItem[] = [];
  for (const entry of entries) {
    if (seen.has(entry.sourceId)) continue;
    missing.push({
      sourceId: entry.sourceId,
      reason: "not shared with the integration",
      role: entry.role,
      title: entry.title,
    });
  }
  return missing;
}

function entryOf(name: string): InventoryEntry | null {
  if (name.endsWith("/") || name.split("/").includes("__MACOSX")) return null;
  const base = name.split("/").pop() ?? name;
  const match = NAME.exec(base);
  if (match === null) return null;
  const hex = match[2];
  if (hex === undefined) return null;
  let sourceId: string;
  try {
    sourceId = notionId(hex);
  } catch {
    return null;
  }
  const title = (match[1] ?? "").trim();
  const extension = (match[3] ?? "").toLowerCase();
  return { sourceId, title: title.length === 0 ? "Untitled" : title, role: extension === ".csv" ? "collection" : "page" };
}

function findEocd(bytes: Uint8Array): number {
  const start = Math.max(0, bytes.length - 22 - 65535);
  for (let offset = bytes.length - 22; offset >= start; offset -= 1) {
    if (u32(bytes, offset) !== EOCD) continue;
    const comment = u16(bytes, offset + 20);
    if (offset + 22 + comment === bytes.length) return offset;
  }
  throw new Error("the inventory file is not a zip archive");
}

function u16(bytes: Uint8Array, offset: number): number {
  const lo = bytes[offset];
  const hi = bytes[offset + 1];
  if (lo === undefined || hi === undefined) throw new Error("the inventory file is not a zip archive");
  return lo | (hi << 8);
}

function u32(bytes: Uint8Array, offset: number): number {
  const b0 = bytes[offset];
  const b1 = bytes[offset + 1];
  const b2 = bytes[offset + 2];
  const b3 = bytes[offset + 3];
  if (b0 === undefined || b1 === undefined || b2 === undefined || b3 === undefined) {
    throw new Error("the inventory file is not a zip archive");
  }
  return (b0 | (b1 << 8) | (b2 << 16) | (b3 << 24)) >>> 0;
}
