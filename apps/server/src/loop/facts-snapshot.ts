import type { DatabaseSync } from "node:sqlite";
import { readTurnSources } from "../bots/files.js";
import { readCompaction } from "./compact.js";
import type { TurnSources } from "./context.js";

interface Snapshot {
  readonly through: number | null;
  readonly botId: string;
  readonly facts: string;
  readonly truncated: boolean;
}

const MAX_SNAPSHOTS = 1000;
const snapshots = new WeakMap<DatabaseSync, Map<string, Snapshot>>();

export function sessionSources(
  db: DatabaseSync,
  dataDir: string,
  botId: string,
  conversationId: string,
  person: string | null = null,
): TurnSources {
  const sources = readTurnSources(dataDir, botId, person);
  const through = readCompaction(db, conversationId).throughSeq;
  const held = snapshots.get(db) ?? new Map<string, Snapshot>();
  if (!snapshots.has(db)) snapshots.set(db, held);
  let snapshot = held.get(conversationId);
  if (snapshot === undefined || snapshot.through !== through || snapshot.botId !== botId) {
    snapshot = { through, botId, facts: sources.facts, truncated: sources.unread?.facts === true };
    held.delete(conversationId);
    held.set(conversationId, snapshot);
    const oldest = held.keys().next();
    if (held.size > MAX_SNAPSHOTS && !oldest.done) held.delete(oldest.value);
  }
  return { ...sources, facts: snapshot.facts, unread: { ...sources.unread, facts: snapshot.truncated } };
}
