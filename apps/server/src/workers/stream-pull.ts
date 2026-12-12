import type { DatabaseSync } from "node:sqlite";
import { deviceAsks } from "../join/ask.js";
import type { LoopHost } from "../loop/engine.js";
import { pullWorkerEvents } from "./joined-events.js";
import { WORKER_DELTA_MS } from "./stream.js";

const JOINED_STREAM_PULL_MS = WORKER_DELTA_MS;

function startJoinedStreamPull(host: LoopHost): () => void {
  let pulling: Promise<void> | null = null;
  const tick = (): void => {
    if (pulling !== null) return;
    pulling = pullStreamingDevices(host).finally(() => {
      pulling = null;
    });
  };
  const timer = setInterval(tick, JOINED_STREAM_PULL_MS);
  timer.unref();
  return () => {
    clearInterval(timer);
  };
}

export function syncJoinedStreamPull(host: LoopHost, current: (() => void) | null): (() => void) | null {
  if (devicesWithStreamingAcp(host.db).length === 0) {
    current?.();
    return null;
  }
  return current ?? startJoinedStreamPull(host);
}

async function pullStreamingDevices(host: LoopHost): Promise<void> {
  const asks = deviceAsks(host.db);
  for (const device of devicesWithStreamingAcp(host.db)) {
    if (!asks.online(device)) continue;
    try {
      await pullWorkerEvents(host, device);
    } catch {
      continue;
    }
  }
}

function devicesWithStreamingAcp(db: DatabaseSync): string[] {
  const rows = db
    .prepare(
      `SELECT DISTINCT workers.device_id AS device FROM workers
       JOIN devices ON devices.id = workers.device_id
       WHERE devices.kind = 'joined' AND devices.revoked_at IS NULL
         AND workers.status = 'running'
         AND workers.tmux_target LIKE 'acp-%'
       ORDER BY workers.device_id`,
    )
    .all();
  return rows.map((row) => String(row["device"]));
}
