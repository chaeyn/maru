import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { errorCode } from "../../daemon/errors.js";
import { applySkillChange, skillHash } from "../../skills/skills.js";
import { containsSecret } from "../../tools/redact.js";
import type { CountSkip } from "../model.js";
import { directoryNames, isRealDirectory, readRegularBytes, textBytes } from "./files.js";
import type { AgentRecord, LandingPart, PlannedSkillWrite } from "./registry.js";

const SKILL_NAME = /^[a-z0-9-]+$/;
const SKILL_NAME_MAX = 32;
const SKILL_MAX_BYTES = 2 * 1024 * 1024;
const SKILL_MAX_FILES = 200;
const DESCRIPTION_MAX = 200;

interface SkillFile {
  readonly path: string;
  readonly bytes: Buffer;
}

export type SkillRequest =
  | { readonly kind: "folder"; readonly sourcePath: string; readonly name: string; readonly directory: string }
  | { readonly kind: "command"; readonly sourcePath: string; readonly name: string; readonly bytes: Buffer };

export interface SkillLanding extends LandingPart {
  readonly writes: readonly PlannedSkillWrite[];
}

export function emptySkillLanding(): SkillLanding {
  return { source: 0, imported: 0, skipped: [], records: [], writes: [] };
}

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function commandSkillName(relativePath: string): string {
  const parts = relativePath.split("/");
  const file = parts.at(-1) ?? "";
  const base = slugify(file.replace(/\.md$/i, ""));
  const groups = parts.slice(1, -1).map(slugify).filter((part) => part.length > 0);
  if (base.length === 0) return groups.join("-");
  return [...groups, base].join("-");
}

export function folderRequests(root: string, relativeDir: string, exclude: ReadonlySet<string>): SkillRequest[] {
  const absolute = join(root, ...relativeDir.split("/"));
  const requests: SkillRequest[] = [];
  for (const name of directoryNames(absolute)) {
    if (exclude.has(name)) continue;
    const directory = join(absolute, name);
    if (readRegularBytes(join(directory, "SKILL.md")) === null) continue;
    requests.push({ kind: "folder", sourcePath: `${relativeDir}/${name}`, name, directory });
  }
  return requests;
}

export function commandRequests(root: string, relativeDir: string, recursive: boolean): SkillRequest[] {
  const found: string[] = [];
  collectMarkdown(join(root, ...relativeDir.split("/")), relativeDir, recursive, found);
  const requests: SkillRequest[] = [];
  for (const sourcePath of found) {
    const bytes = readRegularBytes(join(root, ...sourcePath.split("/")));
    if (bytes === null) continue;
    const name = commandSkillName(sourcePath);
    requests.push({ kind: "command", sourcePath, name: name.length > 0 ? name : sourcePath, bytes });
  }
  return requests;
}

export function planSkills(input: {
  readonly dataDir: string;
  readonly source: string;
  readonly deviceId: string;
  readonly requests: readonly SkillRequest[];
}): SkillLanding {
  const skipped: CountSkip[] = [];
  const records: AgentRecord[] = [];
  const writes: PlannedSkillWrite[] = [];
  const claimed = new Map<string, string>();
  const usedRows = new Set<string>();
  let imported = 0;
  const ordered = [...input.requests].sort((left, right) => left.sourcePath.localeCompare(right.sourcePath));
  for (const request of ordered) {
    const outcome = planRequest(input, request, claimed, usedRows);
    if (outcome.imported) imported += 1;
    skipped.push(...outcome.skipped);
    if (outcome.record !== null) records.push(outcome.record);
    if (outcome.write !== null) writes.push(outcome.write);
  }
  return { source: ordered.length, imported, skipped, records, writes };
}

export function writePlannedSkills(dataDir: string, skills: readonly PlannedSkillWrite[]): void {
  for (const skill of skills) {
    const result =
      skill.files.length === 0
        ? applySkillChange(dataDir, { kind: "create", name: skill.name, content: skill.content }, null, 1)
        : applySkillChange(
            dataDir,
            { kind: "create", name: skill.name, content: skill.content, files: skill.files },
            null,
            1,
          );
    if (!result.ok && result.reason !== "exists") throw new Error(`skill ${skill.name} was not written`);
  }
}

interface SkillOutcome {
  readonly imported: boolean;
  readonly skipped: readonly CountSkip[];
  readonly record: AgentRecord | null;
  readonly write: PlannedSkillWrite | null;
}

function planRequest(
  input: { readonly dataDir: string; readonly source: string; readonly deviceId: string },
  request: SkillRequest,
  claimed: Map<string, string>,
  usedRows: Set<string>,
): SkillOutcome {
  const prepared = request.kind === "folder" ? prepareFolder(request) : prepareCommand(request);
  if (prepared.kind === "skip") return { imported: false, skipped: prepared.skipped, record: null, write: null };
  return placeSkill(input, prepared, claimed, usedRows);
}

interface PreparedSkill {
  readonly kind: "ready";
  readonly sourcePath: string;
  readonly slug: string;
  readonly content: string;
  readonly files: readonly SkillFile[];
  readonly skipped: readonly CountSkip[];
}

interface SkippedSkill {
  readonly kind: "skip";
  readonly skipped: readonly CountSkip[];
}

function prepareFolder(request: Extract<SkillRequest, { kind: "folder" }>): PreparedSkill | SkippedSkill {
  const slug = slugify(request.name);
  const label = slug.length > 0 ? slug : request.name;
  if (!validSkillName(slug)) return { kind: "skip", skipped: [{ kind: "skill", item: label, reason: "name" }] };
  const collected = collectSkillFiles(request.directory);
  if (!collected.ok) return { kind: "skip", skipped: [{ kind: "skill", item: slug, reason: "too large" }] };
  const skillFile = collected.files.find((file) => file.path === "SKILL.md");
  if (skillFile === undefined) return { kind: "skip", skipped: [{ kind: "skill", item: slug, reason: "not text" }] };
  const text = textBytes(skillFile.bytes);
  if (text === null) return { kind: "skip", skipped: [{ kind: "file", item: `${request.sourcePath}/SKILL.md`, reason: "not text" }] };
  const secretSkips = secretLines(request.sourcePath, collected.files);
  if (bytesHaveSecret(skillFile.bytes)) return { kind: "skip", skipped: secretSkips };
  const files = collected.files.filter((file) => file.path !== "SKILL.md" && !bytesHaveSecret(file.bytes));
  return {
    kind: "ready",
    sourcePath: request.sourcePath,
    slug,
    content: skillMarkdown(text, slug),
    files,
    skipped: secretSkips.filter((skip) => skip.item !== `${request.sourcePath}/SKILL.md`),
  };
}

function prepareCommand(request: Extract<SkillRequest, { kind: "command" }>): PreparedSkill | SkippedSkill {
  const slug = slugify(request.name);
  const label = slug.length > 0 ? slug : request.name;
  if (!validSkillName(slug)) return { kind: "skip", skipped: [{ kind: "skill", item: label, reason: "name" }] };
  const text = textBytes(request.bytes);
  if (text === null) return { kind: "skip", skipped: [{ kind: "file", item: request.sourcePath, reason: "not text" }] };
  if (containsSecret(text)) return { kind: "skip", skipped: [{ kind: "secret", item: request.sourcePath, reason: "withheld" }] };
  return {
    kind: "ready",
    sourcePath: request.sourcePath,
    slug,
    content: commandMarkdown(text, slug),
    files: [],
    skipped: [],
  };
}

function placeSkill(
  input: { readonly dataDir: string; readonly source: string; readonly deviceId: string },
  prepared: PreparedSkill,
  claimed: Map<string, string>,
  usedRows: Set<string>,
): SkillOutcome {
  const rowId = `skills/${prepared.slug}/SKILL.md`;
  const claimedContent = claimed.get(prepared.slug);
  if (claimedContent !== undefined) {
    if (claimedContent === prepared.content) return { imported: true, skipped: prepared.skipped, record: null, write: null };
    return {
      imported: false,
      skipped: [...prepared.skipped, { kind: "skill", item: prepared.slug, reason: "exists" }],
      record: null,
      write: null,
    };
  }
  const stored = storedSkill(input.dataDir, prepared.slug);
  if (skillConflicts(stored, prepared.content)) {
    return {
      imported: false,
      skipped: [...prepared.skipped, { kind: "skill", item: prepared.slug, reason: "exists" }],
      record: null,
      write: null,
    };
  }
  claimed.set(prepared.slug, prepared.content);
  const record = usedRows.has(rowId)
    ? null
    : {
        kind: "file" as const,
        sourceId: `${input.source}:${input.deviceId}:${prepared.sourcePath}`,
        rowId,
      };
  if (record !== null) usedRows.add(rowId);
  if (stored === "absent") {
    return {
      imported: true,
      skipped: prepared.skipped,
      record,
      write: { name: prepared.slug, content: prepared.content, files: prepared.files },
    };
  }
  return { imported: true, skipped: prepared.skipped, record, write: null };
}

function collectMarkdown(dir: string, prefix: string, recursive: boolean, out: string[]): void {
  if (!isRealDirectory(dir)) return;
  const entries = readdirSync(dir, { withFileTypes: true }).slice();
  entries.sort((left, right) => left.name.localeCompare(right.name));
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    const name = entry.name;
    if (entry.isDirectory()) {
      if (recursive) collectMarkdown(join(dir, name), `${prefix}/${name}`, true, out);
      continue;
    }
    if (!entry.isFile() || !name.toLowerCase().endsWith(".md")) continue;
    if (readRegularBytes(join(dir, name)) === null) continue;
    out.push(`${prefix}/${name}`);
  }
}

function skillConflicts(stored: "absent" | "other" | { readonly hash: string }, content: string): boolean {
  if (stored === "absent") return false;
  if (stored === "other") return true;
  return stored.hash !== skillHash(content);
}

function validSkillName(slug: string): boolean {
  return SKILL_NAME.test(slug) && slug.length <= SKILL_NAME_MAX;
}

function secretLines(sourcePath: string, files: readonly SkillFile[]): CountSkip[] {
  return files
    .filter((file) => bytesHaveSecret(file.bytes))
    .map((file) => ({ kind: "secret", item: `${sourcePath}/${file.path}`, reason: "withheld" }));
}

function bytesHaveSecret(bytes: Buffer): boolean {
  return containsSecret(bytes.toString("latin1"));
}

export function collectSkillFiles(
  directory: string,
): { readonly ok: true; readonly files: readonly SkillFile[] } | { readonly ok: false; readonly reason: "too large" } {
  const files: SkillFile[] = [];
  let total = 0;
  const visit = (dir: string, prefix: string): boolean => {
    const entries = readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const absolute = join(dir, entry.name);
      const path = prefix.length === 0 ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isDirectory()) {
        if (!visit(absolute, path)) return false;
        continue;
      }
      if (!entry.isFile()) continue;
      const info = lstatSync(absolute);
      if (info.isSymbolicLink() || !info.isFile()) continue;
      if (files.length >= SKILL_MAX_FILES || total + info.size > SKILL_MAX_BYTES) return false;
      total += info.size;
      files.push({ path, bytes: readFileSync(absolute) });
    }
    return true;
  };
  try {
    if (!visit(directory, "")) return { ok: false, reason: "too large" };
  } catch (error) {
    if (errorCode(error) === "ENOENT" || errorCode(error) === "ENOTDIR") return { ok: true, files: [] };
    throw error;
  }
  files.sort((left, right) => left.path.localeCompare(right.path));
  return { ok: true, files };
}

function storedSkill(dataDir: string, name: string): "absent" | "other" | { readonly hash: string } {
  const folder = join(dataDir, "skills", name);
  let info;
  try {
    info = lstatSync(folder);
  } catch (error) {
    if (errorCode(error) === "ENOENT") return "absent";
    throw error;
  }
  if (!info.isDirectory() && !info.isSymbolicLink()) return "other";
  const file = join(folder, "SKILL.md");
  let fileInfo;
  try {
    fileInfo = lstatSync(file);
  } catch (error) {
    if (errorCode(error) === "ENOENT") return "other";
    throw error;
  }
  if (!fileInfo.isFile() && !fileInfo.isSymbolicLink()) return "other";
  const text = textBytes(readFileSync(file));
  if (text === null) return "other";
  return { hash: skillHash(text) };
}

export function skillMarkdown(raw: string, slug: string): string {
  const split = splitFront(raw);
  if (split.front === null) return `---\nname: ${slug}\n---\n${raw}`;
  if (fieldValue(split.front, "name") === slug) return raw;
  const lines = split.front.filter((line) => !/^name\s*:/.test(line.trim()));
  lines.unshift(`name: ${slug}`);
  return `---\n${lines.join("\n")}\n---\n${split.body}`;
}

export function commandMarkdown(raw: string, slug: string): string {
  const split = splitFront(raw);
  const fields = split.front ?? [];
  let description = fieldValue(fields, "description") ?? "";
  if (description === "" || description === ">" || description === "|" || description === ">-" || description === "|-") {
    description = firstBodyLine(split.body);
  }
  return `---\nname: ${slug}\ndescription: ${yamlScalar(description)}\n---\n${split.body}`;
}

function splitFront(raw: string): { readonly front: string[] | null; readonly body: string } {
  const lines = raw.split("\n");
  const first = lines[0]?.replace(/\r$/, "").trim();
  if (first !== "---") return { front: null, body: raw };
  const front: string[] = [];
  for (let index = 1; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    if (line.replace(/\r$/, "").trim() === "---") return { front, body: lines.slice(index + 1).join("\n") };
    front.push(line.replace(/\r$/, ""));
  }
  return { front: null, body: raw };
}

function fieldValue(lines: readonly string[], key: string): string | undefined {
  for (const line of lines) {
    const match = /^([A-Za-z][A-Za-z0-9_-]*):\s*(.*)$/.exec(line.trim());
    const found = match?.[1];
    const value = match?.[2];
    if (found !== key || value === undefined) continue;
    return unquote(value.trim());
  }
  return undefined;
}

function unquote(value: string): string {
  if (value.length < 2) return value;
  const first = value[0];
  const last = value[value.length - 1];
  if ((first === '"' && last === '"') || (first === "'" && last === "'")) return value.slice(1, -1);
  return value;
}

function firstBodyLine(body: string): string {
  for (const line of body.split("\n")) {
    const trimmed = line.replace(/\r$/, "").trim();
    if (trimmed.length > 0) return trimmed.slice(0, DESCRIPTION_MAX);
  }
  return "";
}

function yamlScalar(value: string): string {
  if (value === "") return '""';
  if (/^[A-Za-z0-9][A-Za-z0-9 ._/-]*$/.test(value)) return value;
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}
