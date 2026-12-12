import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { appendEvent, withTransaction } from "../db/database.js";
import { int, text, textOrNull } from "../db/rows.js";
import { startTurn, type LoopHost } from "../loop/engine.js";

const OPEN_RUN_LIMIT = 2;
const KEPT_RUNS = 50;

type Accepted = "queued" | "dropped" | "gone";

interface HookEvent {
  readonly name: string;
  readonly delivery: string | null;
  readonly text: string;
}

interface HookEnd {
  readonly turnId: string;
  readonly outcome: "done" | "error" | "quiet";
  readonly card: string | null;
  readonly answer?: string;
}

const hosts = new WeakMap<DatabaseSync, LoopHost>();

export function startHooks(host: LoopHost): () => void {
  hosts.set(host.db, host);
  const nowIso = host.now().toISOString();
  const running = host.db.prepare("SELECT id, hook_id, turn_id FROM hook_runs WHERE status = 'running'").all();
  for (const row of running) {
    const turnId = textOrNull(row, "turn_id");
    if (turnId !== null && turnRunning(host.db, turnId)) continue;
    withTransaction(host.db, () => {
      endRun(host.db, text(row, "id"), text(row, "hook_id"), "error", null, nowIso, null);
    });
  }
  const waiting = host.db.prepare("SELECT DISTINCT hook_id FROM hook_runs WHERE status = 'queued'").all();
  for (const row of waiting) drain(host, text(row, "hook_id"));
  host.hub.flush();
  return () => {
    if (hosts.get(host.db) === host) hosts.delete(host.db);
  };
}

export function acceptDelivery(host: LoopHost, hookId: string, event: HookEvent, now: Date): Accepted {
  const nowIso = now.toISOString();
  const accepted = withTransaction(host.db, (): Accepted => {
    const hook = host.db.prepare("SELECT enabled FROM hooks WHERE id = ?").get(hookId);
    if (hook === undefined || int(hook, "enabled") !== 1) return "gone";
    const open = host.db
      .prepare("SELECT count(*) AS n FROM hook_runs WHERE hook_id = ? AND status IN ('queued', 'running')")
      .get(hookId);
    const full = open !== undefined && int(open, "n") >= OPEN_RUN_LIMIT;
    host.db
      .prepare("UPDATE hooks SET deliveries = deliveries + 1, dropped = dropped + ?, last_delivery_at = ? WHERE id = ?")
      .run(full ? 1 : 0, nowIso, hookId);
    appendEvent(host.db, { type: "hook", ref: hookId, createdAt: nowIso });
    if (full) return "dropped";
    host.db
      .prepare(
        `INSERT INTO hook_runs (id, hook_id, event, delivery, event_text, status, turn_id, card_message_id, received_at, ended_at)
         VALUES (?, ?, ?, ?, ?, 'queued', NULL, NULL, ?, NULL)`,
      )
      .run(randomUUID(), hookId, event.name, event.delivery, event.text, nowIso);
    return "queued";
  });
  if (accepted === "queued") drain(host, hookId);
  host.hub.flush();
  return accepted;
}

export function finishHookTurn(db: DatabaseSync, nowIso: string, end: HookEnd): void {
  if (end.turnId.length === 0) return;
  const row = db.prepare("SELECT id, hook_id FROM hook_runs WHERE turn_id = ? AND status = 'running'").get(end.turnId);
  if (row === undefined) return;
  const hookId = text(row, "hook_id");
  withTransaction(db, () => {
    endRun(db, text(row, "id"), hookId, end.outcome, end.card, nowIso, end.answer ?? null);
  });
  const host = hosts.get(db);
  if (host === undefined) return;
  setImmediate(() => {
    try {
      drain(host, hookId);
      host.hub.flush();
    } catch {} // oxlint-disable-line no-empty
  });
}

function drain(host: LoopHost, hookId: string): void {
  const claimed = withTransaction(host.db, () => {
    const hook = host.db.prepare("SELECT bot_id, prompt, enabled FROM hooks WHERE id = ?").get(hookId);
    if (hook === undefined) return null;
    if (int(hook, "enabled") !== 1) {
      host.db.prepare("DELETE FROM hook_runs WHERE hook_id = ? AND status = 'queued'").run(hookId);
      return null;
    }
    const busy = host.db.prepare("SELECT 1 FROM hook_runs WHERE hook_id = ? AND status = 'running' LIMIT 1").get(hookId);
    if (busy !== undefined) return null;
    const next = host.db
      .prepare("SELECT id FROM hook_runs WHERE hook_id = ? AND status = 'queued' ORDER BY received_at, rowid LIMIT 1")
      .get(hookId);
    if (next === undefined) return null;
    const runId = text(next, "id");
    host.db.prepare("UPDATE hook_runs SET status = 'running' WHERE id = ?").run(runId);
    return { runId, botId: text(hook, "bot_id"), prompt: text(hook, "prompt") };
  });
  if (claimed === null) return;
  try {
    const { turn } = startTurn(host, {
      conversationId: mainConversation(host.db, claimed.botId),
      trigger: "routine",
      routineId: hookId,
      prompt: claimed.prompt,
    });
    host.db.prepare("UPDATE hook_runs SET turn_id = ? WHERE id = ?").run(turn, claimed.runId);
  } catch {
    withTransaction(host.db, () => {
      endRun(host.db, claimed.runId, hookId, "error", null, host.now().toISOString(), null);
    });
    drain(host, hookId);
  }
}

function endRun(
  db: DatabaseSync,
  runId: string,
  hookId: string,
  status: HookEnd["outcome"],
  card: string | null,
  nowIso: string,
  answer: string | null,
): void {
  const updated = db
    .prepare(
      "UPDATE hook_runs SET status = ?, card_message_id = ?, answer = ?, ended_at = ?, event_text = '' WHERE id = ? AND status = 'running'",
    )
    .run(status, card, answer, nowIso, runId);
  if (Number(updated.changes) === 0) return;
  db.prepare(
    `DELETE FROM hook_runs WHERE hook_id = ? AND ended_at IS NOT NULL AND id NOT IN (
       SELECT id FROM hook_runs WHERE hook_id = ? AND ended_at IS NOT NULL ORDER BY ended_at DESC, rowid DESC LIMIT ?
     )`,
  ).run(hookId, hookId, KEPT_RUNS);
  appendEvent(db, { type: "hook", ref: hookId, createdAt: nowIso });
}

function turnRunning(db: DatabaseSync, turnId: string): boolean {
  return db.prepare("SELECT 1 FROM turns WHERE id = ? AND status = 'running' LIMIT 1").get(turnId) !== undefined;
}

function mainConversation(db: DatabaseSync, botId: string): string {
  const row = db
    .prepare("SELECT id FROM conversations WHERE bot_id = ? AND kind = 'main' ORDER BY created_at, id LIMIT 1")
    .get(botId);
  if (row === undefined) throw new Error(`no main conversation for ${botId}`);
  return text(row, "id");
}
