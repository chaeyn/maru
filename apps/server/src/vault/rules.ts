import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { isPlainObject } from "@chaeyn/maru-protocol";
import { errorCode } from "../daemon/errors.js";
import { memoryFolderName, OWNER_FILE } from "./memory.js";
import { folderPath, MEMORY_FOLDER } from "./vault.js";

export interface FolderRule {
  readonly folder: string;
  readonly name: string;
  readonly botId: string | null;
}

export interface VaultRules {
  readonly owners: readonly FolderRule[];
  readonly private: readonly FolderRule[];
  readonly localOnlySources: readonly string[];
}

type NamedFolder = Omit<FolderRule, "botId">;

export interface ParsedRules {
  readonly owners: readonly NamedFolder[];
  readonly private: readonly NamedFolder[];
  readonly localOnlySources: readonly string[];
}

export const RULES_FILE = ".maru/vault.json";
export const NO_RULES: VaultRules = { owners: [], private: [], localOnlySources: [] };

export function parseRules(text: string): ParsedRules | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isPlainObject(raw)) return null;
  const owners = namedFolders(raw["owners"]);
  const hidden = namedFolders(raw["private"]);
  const sources: unknown = raw["localOnlySources"] ?? [];
  if (owners === null || hidden === null) return null;
  if (!Array.isArray(sources) || !sources.every((source): source is string => typeof source === "string" && source.length > 0)) return null;
  return { owners, private: hidden, localOnlySources: sources };
}

export function hiddenFrom(rules: VaultRules, path: string, bot: string | null): boolean {
  if (bot === null) return false;
  const rule = deepest(rules.private, path);
  return rule !== null && rule.botId !== bot;
}

export function ownerRefusal(rules: VaultRules, path: string, bot: string | null): string | null {
  if (bot === null) return null;
  const rule = deepest(rules.owners, path);
  return rule === null || rule.botId === bot ? null : `only ${rule.name} writes here; use add_to_inbox`;
}

export function isLocalOnly(rules: VaultRules, source: string): boolean {
  return rules.localOnlySources.some((prefix) => source.startsWith(prefix));
}

export async function loadRules(root: string, previous: VaultRules, log: (message: string) => void): Promise<VaultRules> {
  let text: string;
  try {
    text = await readFile(join(root, ...RULES_FILE.split("/")), "utf8");
  } catch (error) {
    if (errorCode(error) === "ENOENT" || errorCode(error) === "ENOTDIR") return NO_RULES;
    text = "";
  }
  const parsed = parseRules(text);
  if (parsed === null) {
    log(`${RULES_FILE} does not parse; its private folders stay private until it does`);
    return { ...NO_RULES, private: previous.private };
  }
  const withBot = async (entry: NamedFolder): Promise<FolderRule> => ({ ...entry, botId: await botIdOf(root, entry.name, log) });
  return {
    owners: await Promise.all(parsed.owners.map(withBot)),
    private: await Promise.all(parsed.private.map(withBot)),
    localOnlySources: parsed.localOnlySources,
  };
}

function namedFolders(value: unknown): NamedFolder[] | null {
  if (value === undefined) return [];
  if (!isPlainObject(value)) return null;
  const out: NamedFolder[] = [];
  for (const [key, name] of Object.entries(value)) {
    let folder: string;
    try {
      folder = folderPath(key);
    } catch {
      return null;
    }
    if (folder.length === 0 || typeof name !== "string" || name.trim().length === 0) return null;
    out.push({ folder, name: name.trim() });
  }
  return out;
}

function deepest(rules: readonly FolderRule[], path: string): FolderRule | null {
  const lower = path.toLowerCase();
  let found: FolderRule | null = null;
  for (const rule of rules) {
    if (!lower.startsWith(`${rule.folder.toLowerCase()}/`)) continue;
    if (found === null || rule.folder.length > found.folder.length) found = rule;
  }
  return found;
}

async function botIdOf(root: string, name: string, log: (message: string) => void): Promise<string | null> {
  const id = memoryFolderName(name) === name ? (await readFile(join(root, MEMORY_FOLDER, name, OWNER_FILE), "utf8").catch(() => "")).trim() : "";
  if (id.length > 0) return id;
  log(`${RULES_FILE} names ${name}, which has no bot folder in ${MEMORY_FOLDER}/; it matches no bot`);
  return null;
}
