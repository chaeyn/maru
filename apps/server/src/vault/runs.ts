import type { DatabaseSync } from "node:sqlite";
import { withTransaction } from "../db/database.js";

export type RunKind = "tidy" | "lint";

export interface RunCounts {
  readonly seen: number;
  readonly written: number;
  readonly proposals: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
}

export interface VaultRun extends RunCounts {
  readonly kind: RunKind;
  readonly started: string;
  readonly ended: string;
  readonly error: string | null;
}

export const LOCK_STALE_MS = 30 * 60 * 1000;
export const LINT_EVERY_MS = 24 * 60 * 60 * 1000;
export const KEEP_RUNS_MS = 90 * 24 * 60 * 60 * 1000;
export const FAILURES_BEFORE_WAIT = 3;
export const WAITS_MS = [1, 4, 24].map((hours) => hours * 60 * 60 * 1000);
export const ZERO: RunCounts = { seen: 0, written: 0, proposals: 0, inputTokens: 0, outputTokens: 0 };

export function startRun(db: DatabaseSync, root: string, kind: RunKind, now: Date, pid: number, log: (message: string) => void): number | null {
  return withTransaction(db, () => {
    const held = db.prepare("SELECT id, started FROM vault_runs WHERE root = ? AND ended IS NULL").get(root) as { id: number; started: string } | undefined;
    if (held !== undefined) {
      if (now.getTime() - Date.parse(held.started) < LOCK_STALE_MS) return null;
      db.prepare("UPDATE vault_runs SET ended = ?, error = ? WHERE id = ?").run(now.toISOString(), "the lock was taken over after 30 minutes", held.id);
      log(`vault tidy took over a lock held since ${held.started}`);
    }
    db.prepare("DELETE FROM vault_runs WHERE ended IS NOT NULL AND ended < ?").run(new Date(now.getTime() - KEEP_RUNS_MS).toISOString());
    const row = db.prepare("INSERT INTO vault_runs (root, kind, pid, started) VALUES (?, ?, ?, ?) RETURNING id").get(root, kind, pid, now.toISOString()) as { id: number };
    return row.id;
  });
}

export function endRun(db: DatabaseSync, id: number, now: Date, counts: RunCounts, error: string | null): void {
  db.prepare("UPDATE vault_runs SET ended = ?, seen = ?, written = ?, proposals = ?, input_tokens = ?, output_tokens = ?, error = ? WHERE id = ?").run(
    now.toISOString(),
    counts.seen,
    counts.written,
    counts.proposals,
    counts.inputTokens,
    counts.outputTokens,
    error,
    id,
  );
}

export function lintDue(db: DatabaseSync, root: string, now: Date): boolean {
  const row = db.prepare("SELECT max(started) AS started FROM vault_runs WHERE root = ? AND kind = 'lint' AND ended IS NOT NULL").get(root) as { started: string | null };
  return row.started === null || now.getTime() - Date.parse(row.started) >= LINT_EVERY_MS;
}

export function waitUntil(db: DatabaseSync, root: string): Date | null {
  const rows = db
    .prepare("SELECT ended, error FROM vault_runs WHERE root = ? AND kind = 'tidy' AND ended IS NOT NULL ORDER BY started DESC, id DESC LIMIT ?")
    .all(root, FAILURES_BEFORE_WAIT + WAITS_MS.length) as { ended: string; error: string | null }[];
  const failures = rows.findIndex((row) => row.error === null);
  const streak = failures === -1 ? rows.length : failures;
  const last = rows[0];
  if (streak < FAILURES_BEFORE_WAIT || last === undefined) return null;
  const wait = WAITS_MS[Math.min(streak - FAILURES_BEFORE_WAIT, WAITS_MS.length - 1)] ?? 0;
  return new Date(Date.parse(last.ended) + wait);
}

export function lastRun(db: DatabaseSync, root: string): VaultRun | null {
  const row = db
    .prepare(
      `SELECT kind, started, ended, seen, written, proposals, input_tokens AS inputTokens, output_tokens AS outputTokens, error
       FROM vault_runs WHERE root = ? AND ended IS NOT NULL ORDER BY started DESC, id DESC LIMIT 1`,
    )
    .get(root) as VaultRun | undefined;
  return row ?? null;
}
