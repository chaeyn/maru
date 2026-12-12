import type { DatabaseSync } from "node:sqlite";
import { text } from "../db/rows.js";
import { onTurnEnded } from "../loop/engine.js";
import { hasNewEvidence, noteBotReflected, readLoopState, runSkillReflection, type SkillLoopHost } from "./loop.js";

export const REFLECT_INTERVAL_MS = 10 * 60_000;

export interface ReflectorTimers {
  set(run: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

interface SkillReflector {
  turnEnded(conversationId: string): void;
  idle(): Promise<void>;
  stop(): void;
}

const realTimers: ReflectorTimers = {
  set: (run, ms) => {
    const handle = setTimeout(run, ms);
    handle.unref();
    return handle;
  },
  clear: (handle) => {
    clearTimeout(handle as ReturnType<typeof setTimeout>);
  },
};

export function createSkillReflector(
  host: SkillLoopHost,
  options: { readonly intervalMs?: number; readonly timers?: ReflectorTimers } = {},
): SkillReflector {
  const intervalMs = options.intervalMs ?? REFLECT_INTERVAL_MS;
  const timers = options.timers ?? realTimers;
  const conversations = new Set<string>();
  const bots = new Set<string>();
  let running: Promise<void> | null = null;
  let timer: { handle: unknown; at: number } | null = null;
  let stopped = false;

  const arm = (ms: number): void => {
    if (stopped) return;
    const at = host.now().getTime() + ms;
    if (timer !== null && timer.at <= at) return;
    if (timer !== null) timers.clear(timer.handle);
    timer = { handle: timers.set(pump, ms), at };
  };

  function pump(): void {
    timer = null;
    if (stopped) return;
    try {
      step();
    } catch {} // oxlint-disable-line no-empty
  }

  function step(): void {
    const { db } = host;
    const state = readLoopState(db);
    if (!state.enabled) {
      conversations.clear();
      bots.clear();
      return;
    }
    const now = host.now();
    for (const conversationId of conversations) for (const bot of evidenceBots(db, conversationId)) bots.add(bot);
    conversations.clear();
    for (const bot of bots) if (!hasNewEvidence(db, now, bot)) bots.delete(bot);
    if (running !== null || bots.size === 0) return;
    let soonest = Number.POSITIVE_INFINITY;
    for (const bot of bots) {
      const mark = state.reflected[bot];
      const due = mark === undefined ? 0 : Date.parse(mark) + intervalMs;
      if (due > now.getTime()) {
        soonest = Math.min(soonest, due);
        continue;
      }
      bots.delete(bot);
      noteBotReflected(db, bot, now.toISOString());
      running = runSkillReflection(host, { trigger: "schedule", scope: bot }).then(
        () => undefined,
        () => undefined,
      );
      void running.then(() => {
        running = null;
        arm(0);
      });
      return;
    }
    if (Number.isFinite(soonest)) arm(soonest - now.getTime());
  }

  const turnEnded = (conversationId: string): void => {
    if (stopped) return;
    conversations.add(conversationId);
    arm(0);
  };
  const unsubscribe = onTurnEnded(host.db, (_turnId, conversationId) => {
    turnEnded(conversationId);
  });

  return {
    turnEnded,
    idle: async () => {
      let current = running;
      while (current !== null) {
        await current;
        current = running;
      }
    },
    stop() {
      stopped = true;
      unsubscribe();
      if (timer !== null) timers.clear(timer.handle);
      timer = null;
      conversations.clear();
      bots.clear();
    },
  };
}

function evidenceBots(db: DatabaseSync, conversationId: string): string[] {
  return db
    .prepare("SELECT DISTINCT bot_id FROM skill_evidence WHERE conversation_id = ?")
    .all(conversationId)
    .map((row) => text(row, "bot_id"));
}
