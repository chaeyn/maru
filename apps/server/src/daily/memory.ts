import { appendFileSync, lstatSync, readdirSync, rmdirSync, unlinkSync } from "node:fs";
import type { Stats } from "node:fs";
import { join, relative, sep } from "node:path";

const DAY_MS = 24 * 60 * 60 * 1000;
const EPISODIC_NAME = /^(\d{4})-(\d{2})-(\d{2})\.md$/;

export const CLEANUP_DEFAULTS = {
  cacheMaxAgeDays: 7,
  cacheMaxBytes: 500 * 1024 * 1024,
  logsMaxAgeDays: 14,
  logsMaxBytes: 200 * 1024 * 1024,
  episodicRetentionDays: null as number | null,
} as const;

export interface CleanupPolicy {
  cacheMaxAgeDays: number;
  cacheMaxBytes: number;
  logsMaxAgeDays: number;
  logsMaxBytes: number;
  episodicRetentionDays: number | null;
}

interface CleanupReport {
  removed: number;
  bytes: number;
  skipped: string[];
}

interface CleanupState {
  removed: number;
  bytes: number;
  readonly skipped: Set<string>;
}

interface FileEntry {
  readonly path: string;
  readonly relative: string;
  readonly size: number;
  readonly modifiedAt: number;
}

export function cleanBotFolder(root: string, now: Date, policy: CleanupPolicy = CLEANUP_DEFAULTS): CleanupReport {
  const state: CleanupState = { removed: 0, bytes: 0, skipped: new Set<string>() };
  cleanSizedArea(
    join(root, "artifacts", "cache"),
    root,
    now,
    policy.cacheMaxAgeDays,
    policy.cacheMaxBytes,
    state,
  );
  cleanSizedArea(join(root, "artifacts", "logs"), root, now, policy.logsMaxAgeDays, policy.logsMaxBytes, state);
  cleanEpisodic(join(root, "memory", "episodic"), root, now, policy.episodicRetentionDays, state);
  if (state.removed > 0) appendHistory(root, now, state);
  return { removed: state.removed, bytes: state.bytes, skipped: [...state.skipped] };
}

function cleanSizedArea(
  areaRoot: string,
  root: string,
  now: Date,
  maxAgeDays: number,
  maxBytes: number,
  state: CleanupState,
): void {
  if (!isRealDirectory(areaRoot, root, state)) return;
  const files: FileEntry[] = [];
  const directories: string[] = [];
  collectFiles(areaRoot, root, state, files, directories);

  const cutoff = now.getTime() - maxAgeDays * DAY_MS;
  const survivors: FileEntry[] = [];
  for (const file of files) {
    if (file.modifiedAt < cutoff) {
      removeFile(file, state);
      continue;
    }
    survivors.push(file);
  }

  survivors.sort((left, right) => left.modifiedAt - right.modifiedAt);
  let total = 0;
  for (const file of survivors) total += file.size;
  for (const file of survivors) {
    if (total <= maxBytes) break;
    if (removeFile(file, state)) total -= file.size;
  }

  pruneEmptyDirectories(directories);
}

function cleanEpisodic(
  areaRoot: string,
  root: string,
  now: Date,
  retentionDays: number | null,
  state: CleanupState,
): void {
  if (!isRealDirectory(areaRoot, root, state)) return;
  let names: string[];
  try {
    names = readdirSync(areaRoot);
  } catch {
    state.skipped.add(toRelative(root, areaRoot));
    return;
  }

  const cutoff = retentionDays === null ? null : startOfUtcDay(now) - retentionDays * DAY_MS;
  for (const name of names) {
    const match = EPISODIC_NAME.exec(name);
    if (match === null) continue;
    const path = join(areaRoot, name);
    let info: Stats;
    try {
      info = lstatSync(path);
    } catch {
      state.skipped.add(toRelative(root, path));
      continue;
    }
    if (info.isSymbolicLink()) {
      state.skipped.add(toRelative(root, path));
      continue;
    }
    if (!info.isFile()) continue;
    if (cutoff === null) continue;
    const day = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    if (!isRealDay(day, match)) continue;
    if (day >= cutoff) continue;
    removeFile({ path, relative: toRelative(root, path), size: info.size, modifiedAt: info.mtimeMs }, state);
  }
}

function collectFiles(
  dir: string,
  root: string,
  state: CleanupState,
  files: FileEntry[],
  directories: string[],
): void {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    state.skipped.add(toRelative(root, dir));
    return;
  }

  for (const name of names) {
    const path = join(dir, name);
    let info: Stats;
    try {
      info = lstatSync(path);
    } catch {
      state.skipped.add(toRelative(root, path));
      continue;
    }
    if (info.isSymbolicLink()) {
      state.skipped.add(toRelative(root, path));
      continue;
    }
    if (info.isDirectory()) {
      directories.push(path);
      collectFiles(path, root, state, files, directories);
      continue;
    }
    if (!info.isFile()) continue;
    files.push({ path, relative: toRelative(root, path), size: info.size, modifiedAt: info.mtimeMs });
  }
}

function removeFile(file: FileEntry, state: CleanupState): boolean {
  try {
    unlinkSync(file.path);
  } catch {
    state.skipped.add(file.relative);
    return false;
  }
  state.removed += 1;
  state.bytes += file.size;
  return true;
}

function pruneEmptyDirectories(directories: string[]): void {
  const ordered = [...directories].sort((left, right) => depth(right) - depth(left));
  for (const dir of ordered) removeIfEmpty(dir);
}

function depth(path: string): number {
  return path.split(sep).length;
}

function removeIfEmpty(dir: string): void {
  try {
    if (readdirSync(dir).length > 0) return;
    rmdirSync(dir);
  } catch {
    return;
  }
}

function isRealDirectory(path: string, root: string, state: CleanupState): boolean {
  let info: Stats;
  try {
    info = lstatSync(path);
  } catch {
    return false;
  }
  if (info.isSymbolicLink()) {
    state.skipped.add(toRelative(root, path));
    return false;
  }
  return info.isDirectory();
}

function appendHistory(root: string, now: Date, state: CleanupState): void {
  const line = `${now.toISOString()} cleanup removed=${String(state.removed)} bytes=${String(state.bytes)}\n`;
  try {
    appendFileSync(join(root, "history.log"), line);
  } catch {
    return;
  }
}

function toRelative(root: string, path: string): string {
  return relative(root, path).split(sep).join("/");
}

function startOfUtcDay(now: Date): number {
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
}

function isRealDay(day: number, match: RegExpExecArray): boolean {
  const parsed = new Date(day);
  return (
    parsed.getUTCFullYear() === Number(match[1]) &&
    parsed.getUTCMonth() === Number(match[2]) - 1 &&
    parsed.getUTCDate() === Number(match[3])
  );
}
