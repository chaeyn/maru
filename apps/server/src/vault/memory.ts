import { copyFile, lstat, mkdir, readdir, readFile, realpath, rename, rm, stat, symlink, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { botFolder } from "../permissions/paths.js";
import { MEMORY_FOLDER, type Vault } from "./vault.js";

interface MemoryBot {
  readonly id: string;
  readonly name: string;
}

export function memoryFolderName(name: string): string {
  const clean = name.replace(/[/\\:]/gu, "-").replace(/\p{Cc}/gu, "-").replace(/^\.+/u, "").trim();
  return clean.length === 0 ? "bot" : clean.slice(0, 120);
}

export const OWNER_FILE = ".maru-bot";

function memoryFolders(bots: readonly MemoryBot[], existing: ReadonlyMap<string, string | null> = new Map()): Map<string, string> {
  const taken = new Map<string, string | null>();
  for (const [name, owner] of existing) taken.set(name.toLowerCase(), owner);
  const out = new Map<string, string>();
  for (const bot of bots) {
    const owned = [...existing].find(([, owner]) => owner === bot.id)?.[0];
    if (owned !== undefined) {
      out.set(bot.id, owned);
      continue;
    }
    const base = memoryFolderName(bot.name);
    const free = (name: string): boolean => {
      const key = name.toLowerCase();
      return !taken.has(key) || taken.get(key) === bot.id;
    };
    const name = free(base) ? base : `${base} (${bot.id})`;
    taken.set(name.toLowerCase(), bot.id);
    out.set(bot.id, name);
  }
  return out;
}

export async function linkBotMemory(vault: Vault, dataDir: string, bots: readonly MemoryBot[], only?: string): Promise<void> {
  const folders = memoryFolders(bots, await existingFolders(join(vault.root, MEMORY_FOLDER)));
  for (const bot of bots) {
    if (only !== undefined && bot.id !== only) continue;
    const folder = folders.get(bot.id) ?? memoryFolderName(bot.name);
    if (await linkOne(vault, dataDir, bot, folder)) await vault.refreshFolder(`${MEMORY_FOLDER}/${folder}`);
  }
}

async function existingFolders(root: string): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const owner = await readFile(join(root, entry.name, OWNER_FILE), "utf8").catch(() => null);
    out.set(entry.name, owner === null ? null : owner.trim());
  }
  return out;
}

async function linkOne(vault: Vault, dataDir: string, bot: MemoryBot, folder: string): Promise<boolean> {
  const root = botFolder(dataDir, bot.id);
  if (!(await isDirectory(root))) return false;
  const memory = join(root, "memory");
  const info = await lstat(memory).catch(() => null);
  const destination = join(vault.root, MEMORY_FOLDER, folder);
  if (info?.isSymbolicLink() === true) {
    const target = await realpath(memory).catch(() => null);
    const current = await realpath(destination).catch(() => null);
    if (target !== null && target === current) {
      await claim(destination, bot.id);
      return false;
    }
    if (target !== null) await copyTree(target, destination);
    await unlink(memory);
  } else if (info?.isDirectory() === true) {
    await copyTree(memory, destination);
    if (await hasContent(memory)) await rename(memory, await backupName(root));
    else await rm(memory, { recursive: true, force: true });
  } else if (info !== null) {
    return false;
  }
  await mkdir(destination, { recursive: true });
  await claim(destination, bot.id);
  await symlink(destination, memory, "dir");
  void vault.commit([`${MEMORY_FOLDER}/${folder}`], bot.name, `memory ${MEMORY_FOLDER}/${folder}`);
  return true;
}

async function claim(folder: string, botId: string): Promise<void> {
  await mkdir(folder, { recursive: true });
  const marker = join(folder, OWNER_FILE);
  const current = await readFile(marker, "utf8").catch(() => null);
  if (current?.trim() !== botId) await writeFile(marker, `${botId}\n`, "utf8");
  await writeFile(join(folder, "facts.md"), "", { encoding: "utf8", flag: "wx" }).catch(() => undefined);
}

async function copyTree(from: string, to: string): Promise<void> {
  await mkdir(to, { recursive: true });
  const entries = await readdir(from, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const source = join(from, entry.name);
    const target = join(to, entry.name);
    if (entry.isDirectory()) {
      await copyTree(source, target);
      continue;
    }
    if (!entry.isFile()) continue;
    await copyFile(source, target);
  }
}

async function hasContent(folder: string): Promise<boolean> {
  const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) {
      if (await hasContent(path)) return true;
      continue;
    }
    const info = await stat(path).catch(() => null);
    if (info === null || info.size > 0) return true;
  }
  return false;
}

async function backupName(root: string): Promise<string> {
  let candidate = join(root, "memory.backup");
  for (let index = 2; await present(candidate); index += 1) candidate = join(root, `memory.backup-${String(index)}`);
  return candidate;
}

async function isDirectory(path: string): Promise<boolean> {
  const info = await stat(path).catch(() => null);
  return info?.isDirectory() === true;
}

async function present(path: string): Promise<boolean> {
  return (await lstat(path).catch(() => null)) !== null;
}
