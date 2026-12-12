import type { DatabaseSync } from "node:sqlite";
import type { SecretStore } from "../secrets/store.js";
import { listConnectors, testConnection, type McpClient } from "./connectors.js";

const RECOVERY_DELAYS_MS: readonly number[] = [60_000, 5 * 60_000, 15 * 60_000];
const RECOVERY_REPEAT_MS = 60 * 60_000;
const TICK_MS = 30_000;

interface Host {
  readonly db: DatabaseSync;
  readonly secrets: SecretStore;
  readonly mcp: McpClient;
  readonly now: () => Date;
  readonly fetch?: typeof fetch;
}

interface Plan {
  attempts: number;
  due: number;
}

export function nextRecoveryDelay(attempts: number): number {
  return RECOVERY_DELAYS_MS[attempts] ?? RECOVERY_REPEAT_MS;
}

export function createConnectorRecovery(host: Host): { tick(): Promise<void>; start(): () => void } {
  const plans = new Map<string, Plan>();
  let running = false;

  async function tick(): Promise<void> {
    if (running) return;
    running = true;
    try {
      const stamp = host.now();
      const broken = new Set<string>();
      for (const connector of listConnectors(host.db).connectors) {
        if (!connector.enabled || connector.auth === "local") continue;
        for (const connection of connector.connections) {
          if (connection.state === "error") broken.add(connection.id);
        }
      }
      for (const id of plans.keys()) if (!broken.has(id)) plans.delete(id);
      for (const id of broken) {
        const plan = plans.get(id) ?? { attempts: 0, due: stamp.getTime() + nextRecoveryDelay(0) };
        plans.set(id, plan);
        if (plan.due > stamp.getTime()) continue;
        const result = await testConnection(host.db, host.secrets, host.mcp, id, stamp.toISOString(), host.fetch).catch(
          () => ({ outcome: "failed" as const }),
        );
        if (result.outcome === "ok") {
          plans.delete(id);
          continue;
        }
        plan.attempts += 1;
        plan.due = host.now().getTime() + nextRecoveryDelay(plan.attempts);
      }
    } finally {
      running = false;
    }
  }

  function start(): () => void {
    const timer = setInterval(() => {
      void tick().catch(() => undefined);
    }, TICK_MS);
    timer.unref();
    return () => {
      clearInterval(timer);
    };
  }

  return { tick, start };
}
