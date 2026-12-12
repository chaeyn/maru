import { redactStoredText } from "../tools/redact.js";
import { WORKER_DELTA_MS } from "./stream.js";

const TEXT_MAX = 100_000;

interface WorkerDelta {
  readonly worker: string;
  readonly tmux: string;
  readonly text: string;
}

interface Slot {
  readonly worker: string;
  tmux: string;
  text: string;
  pending: string;
  shownAt: number;
  timer: ReturnType<typeof setTimeout> | null;
}

const slots = new Map<string, Slot>();

export function noteWorkerDelta(worker: string, tmux: string, text: string): void {
  const next = redactStoredText(text).slice(0, TEXT_MAX);
  if (next.length === 0) return;
  const slot = slots.get(worker);
  if (slot === undefined) {
    slots.set(worker, { worker, tmux, text: next, pending: next, shownAt: Date.now(), timer: null });
    return;
  }
  slot.tmux = tmux;
  slot.pending = next;
  if (slot.timer !== null) return;
  const wait = Math.max(0, WORKER_DELTA_MS - (Date.now() - slot.shownAt));
  slot.timer = setTimeout(() => {
    const current = slots.get(worker);
    if (current === undefined) return;
    current.timer = null;
    current.text = current.pending;
    current.shownAt = Date.now();
  }, wait);
  slot.timer.unref();
}

export function clearWorkerDelta(worker: string): void {
  const slot = slots.get(worker);
  if (slot?.timer !== null && slot?.timer !== undefined) clearTimeout(slot.timer);
  slots.delete(worker);
}

export function liveWorkerDeltas(): WorkerDelta[] {
  const deltas: WorkerDelta[] = [];
  for (const slot of slots.values()) {
    if (slot.text.length === 0) continue;
    deltas.push({ worker: slot.worker, tmux: slot.tmux, text: slot.text });
  }
  return deltas;
}
