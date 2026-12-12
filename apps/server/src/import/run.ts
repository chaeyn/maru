import { randomUUID } from "node:crypto";
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { chmod, mkdir, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Readable } from "node:stream";
import { pathToFileURL } from "node:url";
import { createBot } from "../bots/bots.js";
import { provisionBotFolder } from "../bots/files.js";
import { insertMessage } from "../conversations/messages.js";
import { recountUnread } from "../conversations/read.js";
import { appendEvent, migrate, openDatabase, withTransaction } from "../db/database.js";
import { text } from "../db/rows.js";
import { errorCode } from "../daemon/errors.js";
import { assertDataDirAllowed, DATABASE_FILENAME, DIRECTORY_MODE, FILE_MODE } from "../daemon/paths.js";
import { storeStream } from "../media/store.js";
import { nextRun } from "../routines/schedule.js";
import { CAPABILITIES } from "../workers/workers.js";
import {
  importFolderName,
  isInsideDirectory,
  renderReport,
  REPORT_SOURCE_ID,
  sourceKey,
  type ImportAccount,
  type ImportPlan,
  type KnownConnector,
  type PlannedBot,
  type PlannedConversation,
  type PlannedFile,
  type PlannedMedia,
  type PlannedRoutine,
  type PlannedTranscript,
  type PlannedWorker,
  type Skipped,
} from "./model.js";
import { applyImportedConnectors, connectorsPending, knownConnectorFromRow } from "./mcp.js";
import { readOpenClawState } from "./read.js";
import { compareMessages } from "./transcripts.js";

interface RunImportInput {
  readonly stateDir: string;
  readonly dataDir: string;
  readonly now: string;
  readonly dryRun: boolean;
  readonly home: string;
}

interface Snapshot {
  readonly accounts: readonly ImportAccount[];
  readonly sources: ReadonlySet<string>;
  readonly folder: string | undefined;
  readonly connectors: readonly KnownConnector[];
  readonly accountIds: ReadonlySet<string>;
}

type FileAction = "write" | "record" | "done" | "leave";

interface FileDecision {
  readonly file: PlannedFile;
  readonly action: FileAction;
}

export async function runImport(input: RunImportInput): Promise<string> {
  const stateDir = resolve(input.stateDir);
  const dataDir = resolve(input.dataDir);
  assertStateDirectory(stateDir);
  assertDataDirAllowed(dataDir, input.home);
  if (stateDir === dataDir) {
    throw new Error("refusing to use the OpenClaw directory as the data directory");
  }
  const dbPath = join(dataDir, DATABASE_FILENAME);
  const snapshot = readSnapshot(dbPath);
  const folder = snapshot.folder ?? importFolderName(input.now);
  const plan = readOpenClawState(
    stateDir,
    snapshot.accounts,
    folder,
    {
      connectors: snapshot.connectors,
      sources: snapshot.sources,
      accountIds: snapshot.accountIds,
    },
    input.now,
  );
  const decisions = plan.files.map((file) => decideFile(dataDir, file, plan.bots, snapshot.sources));
  const finished = finishPlan(plan, decisions);
  const report = renderReport(finished);
  if (input.dryRun) return report;
  if (!needsWrite(finished, decisions, report, dataDir, snapshot.sources, folder)) {
    for (const bot of plan.bots) await provisionBotFolder(dataDir, bot.id, bot.name);
    return report;
  }
  await mkdir(dataDir, { recursive: true, mode: DIRECTORY_MODE });
  await chmod(dataDir, DIRECTORY_MODE);
  const db = openDatabase(dbPath);
  try {
    migrate(db);
    applyBots(db, plan.bots, input.now);
    applyTranscripts(db, plan.transcripts, snapshot.sources, input.now);
    applyImportedConnectors(db, dataDir, finished.connectors, input.now);
    for (const bot of plan.bots) await provisionBotFolder(dataDir, bot.id, bot.name);
    applyConversations(db, plan.conversations, input.now);
    applyRoutines(db, plan.routines, input.now);
    applyWorkers(db, plan.workers, input.now);
    const storedMedia = await applyMedia(db, dataDir, plan.media, input.now);
    for (const decision of decisions) {
      if (decision.action !== "write") continue;
      await writeAtomic(dataDir, decision.file.destination, decision.file.bytes);
    }
    recordFiles(db, decisions, `${folder}/report.md`);
    await writeReport(dataDir, `${folder}/report.md`, report);
    recordMedia(db, plan.media, storedMedia);
    db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  } finally {
    db.close();
  }
  return report;
}

function assertStateDirectory(stateDir: string): void {
  let info;
  try {
    info = lstatSync(stateDir);
  } catch (error) {
    if (errorCode(error) === "ENOENT") throw new Error("no OpenClaw state directory", { cause: error });
    throw error;
  }
  if (!info.isDirectory()) throw new Error("no OpenClaw state directory");
}

function readSnapshot(dbPath: string): Snapshot {
  if (!existsSync(dbPath)) {
    return { accounts: [], sources: new Set<string>(), folder: undefined, connectors: [], accountIds: new Set<string>() };
  }
  const db = openImmutable(dbPath);
  try {
    return {
      accounts: loadAccounts(db),
      sources: loadSources(db),
      folder: loadFolder(db),
      connectors: loadConnectors(db),
      accountIds: loadAccountIds(db),
    };
  } finally {
    db.close();
  }
}

function openImmutable(dbPath: string): DatabaseSync {
  const url = pathToFileURL(dbPath);
  url.searchParams.set("mode", "ro");
  url.searchParams.set("immutable", "1");
  return new DatabaseSync(url.href, { readOnly: true });
}

function loadAccounts(db: DatabaseSync): ImportAccount[] {
  if (!tableExists(db, "accounts")) return [];
  const models = new Map<string, string[]>();
  if (tableExists(db, "models")) {
    for (const row of db.prepare("SELECT account_id, model_id FROM models ORDER BY model_id").all()) {
      const accountId = text(row, "account_id");
      const list = models.get(accountId);
      if (list === undefined) models.set(accountId, [text(row, "model_id")]);
      else list.push(text(row, "model_id"));
    }
  }
  return db
    .prepare("SELECT id, provider FROM accounts ORDER BY id")
    .all()
    .map((row) => {
      const id = text(row, "id");
      return { id, provider: text(row, "provider"), models: [...(models.get(id) ?? [])] };
    });
}

function loadConnectors(db: DatabaseSync): KnownConnector[] {
  if (!tableExists(db, "connectors")) return [];
  const labels = new Map<string, string[]>();
  if (tableExists(db, "connections")) {
    for (const row of db.prepare("SELECT connector_id, label FROM connections ORDER BY label").all()) {
      const connectorId = text(row, "connector_id");
      const list = labels.get(connectorId);
      if (list === undefined) labels.set(connectorId, [text(row, "label")]);
      else list.push(text(row, "label"));
    }
  }
  const found: KnownConnector[] = [];
  for (const row of db.prepare("SELECT id, plugin_id, transport, url, command, args, cwd FROM connectors ORDER BY id").all()) {
    const known = knownConnectorFromRow(row, labels.get(text(row, "id")) ?? []);
    if (known !== null) found.push(known);
  }
  return found;
}

function loadAccountIds(db: DatabaseSync): Set<string> {
  const ids = new Set<string>();
  if (!tableExists(db, "accounts")) return ids;
  for (const row of db.prepare("SELECT id FROM accounts").all()) ids.add(text(row, "id"));
  return ids;
}

function loadSources(db: DatabaseSync): Set<string> {
  const sources = new Set<string>();
  if (!tableExists(db, "import_sources")) return sources;
  for (const row of db.prepare("SELECT kind, source_id FROM import_sources").all()) {
    sources.add(sourceKey(text(row, "kind"), text(row, "source_id")));
  }
  return sources;
}

function loadFolder(db: DatabaseSync): string | undefined {
  if (!tableExists(db, "import_sources")) return undefined;
  const row = db.prepare("SELECT row_id FROM import_sources WHERE kind = 'file' AND source_id = ?").get(REPORT_SOURCE_ID);
  if (row === undefined) return undefined;
  const rowId = text(row, "row_id");
  const slash = rowId.lastIndexOf("/");
  if (slash <= 0) return undefined;
  const folder = rowId.slice(0, slash);
  if (folder.startsWith("/") || folder.split("/").includes("..")) return undefined;
  return folder;
}

function tableExists(db: DatabaseSync, name: string): boolean {
  return db.prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) !== undefined;
}

function decideFile(
  dataDir: string,
  file: PlannedFile,
  bots: readonly PlannedBot[],
  sources: ReadonlySet<string>,
): FileDecision {
  if (sources.has(sourceKey("file", file.sourceId))) return { file, action: "done" };
  const existing = readRegular(dataPath(dataDir, file.destination));
  if (existing === "absent") return { file, action: "write" };
  if (existing === "other") return { file, action: "leave" };
  if (existing.equals(file.bytes)) return { file, action: "record" };
  if (isProvisionDefault(file.destination, existing, bots)) return { file, action: "write" };
  return { file, action: "leave" };
}

function isProvisionDefault(destination: string, existing: Buffer, bots: readonly PlannedBot[]): boolean {
  const instructions = /^bots\/([^/]+)\/instructions\.md$/.exec(destination);
  const botId = instructions?.[1];
  if (botId !== undefined) {
    const bot = bots.find((item) => item.id === botId);
    if (bot === undefined) return false;
    const safeName = bot.name.replace(/\r?\n/g, " ");
    return existing.equals(Buffer.from(`# ${safeName}\n`, "utf8"));
  }
  if (/^bots\/[^/]+\/memory\/facts\.md$/.test(destination)) return existing.length === 0;
  return false;
}

function finishPlan(plan: ImportPlan, decisions: readonly FileDecision[]): ImportPlan {
  const left = new Set<string>();
  const extra: Skipped[] = [];
  for (const decision of decisions) {
    if (decision.action !== "leave") continue;
    left.add(decision.file.sourceId);
    extra.push({ kind: "file", sourceId: decision.file.destination, reason: "left in place" });
  }
  const landed = new Set<string>();
  for (const file of plan.files) {
    if (left.has(file.sourceId)) continue;
    for (const origin of file.origins) landed.add(origin);
  }
  return {
    ...plan,
    skipped: [...plan.skipped, ...extra],
    counts: {
      ...plan.counts,
      files: { source: plan.counts.files.source, imported: landed.size },
    },
  };
}

function needsWrite(
  plan: ImportPlan,
  decisions: readonly FileDecision[],
  report: string,
  dataDir: string,
  sources: ReadonlySet<string>,
  folder: string,
): boolean {
  for (const bot of plan.bots) {
    if (!sources.has(sourceKey("bot", bot.sourceId))) return true;
  }
  for (const routine of plan.routines) {
    if (!sources.has(sourceKey("routine", routine.sourceId))) return true;
  }
  for (const worker of plan.workers) {
    if (!sources.has(sourceKey("worker", worker.sourceId))) return true;
  }
  for (const conversation of plan.conversations) {
    if (!sources.has(sourceKey("conversation", conversation.sourceId))) return true;
  }
  for (const media of plan.media) {
    if (!sources.has(sourceKey("media", media.sourceId))) return true;
  }
  for (const decision of decisions) {
    if (decision.action === "write" || decision.action === "record") return true;
  }
  if (!sources.has(sourceKey("file", REPORT_SOURCE_ID))) return true;
  if (connectorsPending(plan.connectors, sources)) return true;
  const existing = readRegular(dataPath(dataDir, `${folder}/report.md`));
  if (!Buffer.isBuffer(existing)) return true;
  return !existing.equals(Buffer.from(report, "utf8"));
}

function applyBots(db: DatabaseSync, bots: readonly PlannedBot[], now: string): void {
  withTransaction(db, () => {
    for (const bot of bots) {
      if (hasSource(db, "bot", bot.sourceId)) continue;
      const conversationId = mainConversation(db, bot.id) ?? randomUUID();
      createBot(db, { id: bot.id, name: bot.name, chain: bot.chain, conversation: conversationId }, now);
      insertSource(db, "bot", bot.sourceId, bot.id);
      const mainId = mainConversation(db, bot.id);
      if (mainId === undefined) throw new Error("bot insert did not create a conversation");
      const conversationSource = `agent:${bot.id}:main`;
      if (!hasSource(db, "conversation", conversationSource)) {
        insertSource(db, "conversation", conversationSource, mainId);
      }
    }
  });
}

function applyConversations(db: DatabaseSync, conversations: readonly PlannedConversation[], now: string): void {
  withTransaction(db, () => {
    for (const conversation of conversations) {
      if (hasSource(db, "conversation", conversation.sourceId)) continue;
      const existing = db.prepare("SELECT kind FROM conversations WHERE id = ?").get(conversation.id);
      if (existing === undefined) {
        db.prepare("INSERT INTO conversations (id, bot_id, kind, title, created_at) VALUES (?, ?, ?, ?, ?)").run(
          conversation.id,
          conversation.botId,
          conversation.kind,
          conversation.title,
          now,
        );
        appendEvent(db, { type: "conversation", ref: conversation.id, createdAt: now });
      }
      insertSource(db, "conversation", conversation.sourceId, conversation.id);
      if (conversation.kind === "team") {
        db.prepare(
          "INSERT INTO team_members (conversation_id, bot_id, role) VALUES (?, ?, 'leader') ON CONFLICT DO NOTHING",
        ).run(conversation.id, conversation.botId);
        for (const member of conversation.members ?? []) {
          db.prepare(
            "INSERT INTO team_members (conversation_id, bot_id, role) VALUES (?, ?, 'member') ON CONFLICT DO NOTHING",
          ).run(conversation.id, member);
        }
      }
    }
  });
}

function applyRoutines(db: DatabaseSync, routines: readonly PlannedRoutine[], now: string): void {
  const at = new Date(now);
  withTransaction(db, () => {
    for (const routine of routines) {
      if (hasSource(db, "routine", routine.sourceId)) continue;
      const next = routine.enabled ? nextRun(routine.schedule, at) : null;
      db.prepare(
        `INSERT INTO routines (id, bot_id, name, prompt, schedule, enabled, last_run_at, next_run_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
      ).run(
        routine.id,
        routine.botId,
        routine.name,
        routine.prompt,
        JSON.stringify(routine.schedule),
        routine.enabled ? 1 : 0,
        next,
        now,
      );
      insertSource(db, "routine", routine.sourceId, routine.id);
      appendEvent(db, { type: "routine", ref: routine.id, createdAt: now });
    }
  });
}

function applyWorkers(db: DatabaseSync, workers: readonly PlannedWorker[], now: string): void {
  withTransaction(db, () => {
    for (const worker of workers) {
      if (hasSource(db, "worker", worker.sourceId)) continue;
      const conversationId = conversationForSource(db, worker.conversationSource);
      if (conversationId === null) {
        throw new Error(`worker ${worker.id} has no conversation ${worker.conversationSource}`);
      }
      const transcript = worker.transcriptConversationId;
      db.prepare(
        `INSERT INTO workers (
          id, bot_id, conversation_id, turn_id, kind, engine, prompt, status, title, progress, activity,
          stop_requested, seen, device_id, folder, placement_reason, tmux_target, transcript_conversation_id,
          capabilities, links, inbox, started_at, updated_at
        ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, NULL, 0, 0, NULL, NULL, NULL, NULL, ?, ?, ?, '[]', ?, ?)`,
      ).run(
        worker.id,
        worker.botId,
        conversationId,
        worker.kind,
        worker.engine,
        worker.prompt,
        worker.status,
        worker.title,
        worker.progress,
        transcript,
        JSON.stringify(CAPABILITIES[worker.kind]),
        linksJson(worker.links),
        worker.startedAt,
        worker.updatedAt,
      );
      insertSource(db, "worker", worker.sourceId, worker.id);
      appendEvent(db, { type: "worker", ref: worker.id, createdAt: now });
    }
  });
}

async function applyMedia(
  db: DatabaseSync,
  dataDir: string,
  media: readonly PlannedMedia[],
  now: string,
): Promise<Map<string, string>> {
  const stored = new Map<string, string>();
  for (const item of media) {
    if (hasSource(db, "media", item.sourceId)) continue;
    let bytes: Buffer;
    try {
      bytes = readFileSync(item.absolute);
    } catch {
      continue;
    }
    const result = await storeStream({
      db,
      dataDir,
      body: Readable.from([bytes]),
      name: item.name,
      type: item.type,
      now,
    });
    const conversationId = item.conversationSource === null ? null : conversationForSource(db, item.conversationSource);
    if (conversationId !== null) {
      db.prepare("UPDATE media SET conversation_id = ? WHERE id = ? AND conversation_id IS NULL").run(
        conversationId,
        result.id,
      );
    }
    stored.set(item.sourceId, result.id);
  }
  return stored;
}

function recordMedia(db: DatabaseSync, media: readonly PlannedMedia[], stored: ReadonlyMap<string, string>): void {
  withTransaction(db, () => {
    for (const item of media) {
      const id = stored.get(item.sourceId);
      if (id === undefined) continue;
      if (hasSource(db, "media", item.sourceId)) continue;
      if (hasMediaSource(db, id)) continue;
      insertSource(db, "media", item.sourceId, id);
    }
  });
}

function hasMediaSource(db: DatabaseSync, rowId: string): boolean {
  return db.prepare("SELECT 1 AS ok FROM import_sources WHERE kind = 'media' AND row_id = ?").get(rowId) !== undefined;
}

function conversationForSource(db: DatabaseSync, sourceId: string): string | null {
  const row = db.prepare("SELECT row_id FROM import_sources WHERE kind = 'conversation' AND source_id = ?").get(sourceId);
  if (row !== undefined) return text(row, "row_id");
  const direct = db.prepare("SELECT id FROM conversations WHERE id = ?").get(sourceId);
  return direct === undefined ? null : text(direct, "id");
}

function linksJson(links: PlannedWorker["links"]): string | null {
  if (links === null) return null;
  const body: Record<string, string> = {};
  if (links.url !== undefined) body.url = links.url;
  if (links.prUrl !== undefined) body.prUrl = links.prUrl;
  if (links.logPath !== undefined) body.logPath = links.logPath;
  return JSON.stringify(body);
}

function applyTranscripts(
  db: DatabaseSync,
  transcripts: readonly PlannedTranscript[],
  sources: ReadonlySet<string>,
  now: string,
): void {
  withTransaction(db, () => {
    for (const transcript of transcripts) {
      const conversationId = mainConversation(db, transcript.botId);
      if (conversationId === undefined) continue;
      const fresh = transcript.messages.filter((message) => !sources.has(sourceKey("message", message.sourceId)));
      if (fresh.length === 0 && transcript.turns.every((turn) => sources.has(sourceKey("turn", turn.sourceId)))) {
        continue;
      }
      const turnIds = new Map<string, string>();
      for (const turn of transcript.turns) {
        if (sources.has(sourceKey("turn", turn.sourceId))) {
          const existing = db.prepare("SELECT row_id FROM import_sources WHERE kind = 'turn' AND source_id = ?").get(turn.sourceId);
          if (existing !== undefined) turnIds.set(turn.sourceId, text(existing, "row_id"));
          continue;
        }
        db.prepare(
          `INSERT INTO turns (
            id, conversation_id, trigger, status, started_at, ended_at, attempts, error,
            queued, status_text, partial_message_id, partial_text, routine_id, prompt
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, NULL, NULL, NULL, NULL)`,
        ).run(
          turn.id,
          conversationId,
          turn.trigger,
          turn.status,
          turn.startedAt,
          turn.endedAt,
          JSON.stringify(turn.attempts),
          turn.error,
        );
        insertSource(db, "turn", turn.sourceId, turn.id);
        turnIds.set(turn.sourceId, turn.id);
      }
      const ordered = [...fresh].sort(compareMessages);
      for (const message of ordered) {
        const turnId = message.turnSourceId === null ? null : (turnIds.get(message.turnSourceId) ?? null);
        insertMessage(db, {
          id: message.id,
          conversationId,
          kind: message.kind,
          authorBotId: message.kind === "user" || message.kind === "event" ? null : transcript.botId,
          turnId,
          text: message.text,
          data: message.data,
          createdAt: message.createdAt,
          unread: false,
        });
        db.prepare("UPDATE messages SET raw = ? WHERE id = ?").run(message.raw, message.id);
        insertSource(db, "message", message.sourceId, message.id);
      }
      for (const reaction of transcript.reactions) {
        if (sources.has(sourceKey("reaction", reaction.sourceId))) continue;
        db.prepare(
          `INSERT INTO reactions (id, message_id, actor, emoji, created_at) VALUES (?, ?, ?, ?, ?)`,
        ).run(reaction.sourceId, reaction.messageId, reaction.actor, reaction.emoji, reaction.createdAt);
        insertSource(db, "reaction", reaction.sourceId, reaction.sourceId);
      }
      db.prepare(
        `UPDATE conversations
         SET read_through_seq = (SELECT coalesce(max(seq), 0) FROM messages WHERE conversation_id = ?)
         WHERE id = ?`,
      ).run(conversationId, conversationId);
      recountUnread(db, conversationId);
      appendEvent(db, { type: "conversation", ref: conversationId, createdAt: now });
    }
  });
}

function recordFiles(db: DatabaseSync, decisions: readonly FileDecision[], reportRelative: string): void {
  withTransaction(db, () => {
    for (const decision of decisions) {
      if (decision.action !== "write" && decision.action !== "record") continue;
      if (hasSource(db, "file", decision.file.sourceId)) continue;
      insertSource(db, "file", decision.file.sourceId, decision.file.destination);
    }
    if (!hasSource(db, "file", REPORT_SOURCE_ID)) insertSource(db, "file", REPORT_SOURCE_ID, reportRelative);
  });
}

function hasSource(db: DatabaseSync, kind: string, sourceId: string): boolean {
  return db.prepare("SELECT 1 AS ok FROM import_sources WHERE kind = ? AND source_id = ?").get(kind, sourceId) !== undefined;
}

function insertSource(db: DatabaseSync, kind: string, sourceId: string, rowId: string): void {
  db.prepare("INSERT INTO import_sources (kind, source_id, row_id) VALUES (?, ?, ?)").run(kind, sourceId, rowId);
}

function mainConversation(db: DatabaseSync, botId: string): string | undefined {
  const row = db.prepare("SELECT id FROM conversations WHERE bot_id = ? AND kind = 'main'").get(botId);
  if (row === undefined) return undefined;
  return text(row, "id");
}

function readRegular(absolute: string): Buffer | "absent" | "other" {
  let info;
  try {
    info = lstatSync(absolute);
  } catch (error) {
    if (errorCode(error) === "ENOENT") return "absent";
    throw error;
  }
  if (info.isSymbolicLink() || !info.isFile()) return "other";
  return readFileSync(absolute);
}

function dataPath(dataDir: string, relativePath: string): string {
  if (relativePath.length === 0 || relativePath.startsWith("/") || relativePath.split("/").includes("..")) {
    throw new Error("refusing a file path outside the data directory");
  }
  const absolute = resolve(dataDir, ...relativePath.split("/"));
  if (!isInsideDirectory(dataDir, absolute)) throw new Error("refusing a file path outside the data directory");
  return absolute;
}

async function writeReport(dataDir: string, relativePath: string, report: string): Promise<void> {
  const bytes = Buffer.from(report, "utf8");
  const existing = readRegular(dataPath(dataDir, relativePath));
  if (Buffer.isBuffer(existing) && existing.equals(bytes)) return;
  await writeAtomic(dataDir, relativePath, bytes);
}

async function writeAtomic(dataDir: string, relativePath: string, bytes: Buffer): Promise<void> {
  const absolute = dataPath(dataDir, relativePath);
  await ensureDirectory(dataDir, dirname(absolute));
  const temporary = join(dirname(absolute), `.${basename(absolute)}.${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, bytes, { mode: FILE_MODE });
    await chmod(temporary, FILE_MODE);
    await rename(temporary, absolute);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
  await chmod(absolute, FILE_MODE);
}

async function ensureDirectory(dataDir: string, directory: string): Promise<void> {
  await mkdir(directory, { recursive: true, mode: DIRECTORY_MODE });
  const root = resolve(dataDir);
  let current = resolve(directory);
  for (let depth = 0; depth < 64; depth += 1) {
    if (current !== root && !isInsideDirectory(root, current)) return;
    await chmod(current, DIRECTORY_MODE);
    if (current === root) return;
    const parent = dirname(current);
    if (parent === current) return;
    current = parent;
  }
}
