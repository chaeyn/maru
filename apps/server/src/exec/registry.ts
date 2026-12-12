import type { DatabaseSync } from "node:sqlite";

export type ExecCancel = { readonly by: "reply"; readonly text: string } | { readonly by: "skip" };

interface LiveExec {
  readonly id: string;
  readonly device: string;
  readonly joined: boolean;
  readonly sshAlias: string | null;
  readonly conversation: string | null;
  readonly turn: string | null;
  readonly abort: AbortController;
  tmux: string | null;
  typed: string;
  cancel: ExecCancel | null;
}

const TYPED_KEEP = 65_536;

const registries = new WeakMap<DatabaseSync, Map<string, LiveExec>>();

function registry(db: DatabaseSync): Map<string, LiveExec> {
  const known = registries.get(db);
  if (known !== undefined) return known;
  const created = new Map<string, LiveExec>();
  registries.set(db, created);
  return created;
}

type ExecEntry = Pick<LiveExec, "id" | "device" | "joined" | "sshAlias"> &
  Partial<Pick<LiveExec, "conversation" | "turn">>;

export function openExec(db: DatabaseSync, entry: ExecEntry): LiveExec {
  const live: LiveExec = {
    id: entry.id,
    device: entry.device,
    joined: entry.joined,
    sshAlias: entry.sshAlias,
    conversation: entry.conversation ?? null,
    turn: entry.turn ?? null,
    abort: new AbortController(),
    tmux: null,
    typed: "",
    cancel: null,
  };
  registry(db).set(entry.id, live);
  return live;
}

export function findExec(db: DatabaseSync, id: string): LiveExec | null {
  return registry(db).get(id) ?? null;
}

export function noteTyped(db: DatabaseSync, id: string, text: string): void {
  const live = registry(db).get(id);
  if (live !== undefined) live.typed = (live.typed + text).slice(-TYPED_KEEP);
}

export function closeExec(db: DatabaseSync, id: string): void {
  registry(db).delete(id);
}

export function cancelExec(db: DatabaseSync, id: string, cancel: ExecCancel): boolean {
  const live = registry(db).get(id);
  if (live === undefined || live.cancel !== null) return false;
  live.cancel = cancel;
  live.abort.abort();
  return true;
}

function waitingExecs(db: DatabaseSync, conversation: string): LiveExec[] {
  return [...registry(db).values()].filter((live) => live.conversation === conversation && live.cancel === null);
}

export function isWaitingOnTerminal(db: DatabaseSync, conversation: string): boolean {
  return waitingExecs(db, conversation).length > 0;
}

export function cancelWaiting(db: DatabaseSync, conversation: string, text: string): boolean {
  let any = false;
  for (const live of waitingExecs(db, conversation)) {
    if (cancelExec(db, live.id, { by: "reply", text })) any = true;
  }
  return any;
}
