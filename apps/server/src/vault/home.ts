import { closeSync, constants, fstatSync, openSync, readSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { readVaultSetting } from "./host.js";
import { splitFrontMatter } from "./note.js";
import { HOME_NOTE } from "./vault.js";

export const HOME_CHARS = 2_000;

export function readHome(db: DatabaseSync): string {
  const root = readVaultSetting(db);
  if (root === null) return "";
  let fd: number;
  try {
    fd = openSync(join(root, HOME_NOTE), constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch {
    return "";
  }
  try {
    if (!fstatSync(fd).isFile()) return "";
    const buffer = Buffer.alloc(HOME_CHARS * 4);
    const length = readSync(fd, buffer, 0, buffer.length, 0);
    return splitFrontMatter(buffer.subarray(0, length).toString("utf8").replace(/^﻿/u, "")).body.trim().slice(0, HOME_CHARS).trim();
  } catch {
    return "";
  } finally {
    closeSync(fd);
  }
}
