import { lstat, readdir } from "node:fs/promises";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import {
  parseReleaseVersion,
  PROTOCOL_VERSION,
  type MoveBlocker,
  type Params,
  type Result,
} from "@chaeyn/maru-protocol";
import { SCHEMA_VERSION } from "../db/schema.js";
import { readDevice } from "../devices/devices.js";
import { serverVersion } from "../release/version.js";
import type { SecretStore } from "../secrets/store.js";
import type { CarryTargets } from "./carry.js";
import { checkMove, type CheckSource } from "./check.js";
import type { TargetFacts } from "./target.js";

const GIB = 1024 ** 3;

export interface FullCheckSource extends CheckSource {
  readonly dataDir: string;
  readonly secrets: SecretStore;
  readonly targets: CarryTargets | null;
}

export async function checkWithTarget(
  source: FullCheckSource,
  params: Params<"primary.check">,
): Promise<Result<"primary.check">> {
  const base = checkMove(source, params);
  const lost = source.secretsLocked
    ? []
    : lostSecretNames(source.db, await source.secrets.ids());
  const device = readDevice(source.db, params.target);
  const blocked = (extra: MoveBlocker[]): Result<"primary.check"> => ({
    ...base,
    blockers: [...base.blockers, ...extra],
    secrets: { carry: false, lost },
  });
  if (device === null || base.blockers.some((entry) => entry.on === "target"))
    return blocked([]);
  const carry = source.targets?.(device) ?? null;
  if (carry === null)
    return blocked([
      on(
        `Moving to ${device.name} is not built yet. Add it as an ssh device and move to that.`,
      ),
    ]);
  let facts: TargetFacts;
  try {
    facts = await carry.probe();
  } catch (error) {
    return blocked([
      on(
        error instanceof Error
          ? error.message
          : `${device.name} did not answer.`,
      ),
    ]);
  }
  const needed = 2 * (await directoryBytes(source.dataDir)) + GIB;
  const carrySecrets = facts.sealing !== "none";
  return {
    ...base,
    blockers: [
      ...base.blockers,
      ...factBlockers(device.name, facts, needed, installCommand(serverVersion())),
    ],
    notes: [...base.notes, ...lingerNotes(device.name, facts)],
    secrets: { carry: carrySecrets, lost: carrySecrets ? [] : lost },
  };
}

export function installCommand(version: string): string {
  const channel = parseReleaseVersion(version)?.channel === "beta" ? "beta" : "stable";
  return `curl -fsSL https://maru.chaeyn.com/install.sh | MARU_CHANNEL=${channel} sh -s -- --server --service`;
}

export function lingerNotes(name: string, facts: TargetFacts): string[] {
  return facts.linger === false
    ? [
        `Maru Server on ${name} stops when you sign out of it. The move turns on lingering there; if that is refused, run on ${name}: ${LINGER_FIX}`,
      ]
    : [];
}

export const LINGER_FIX = "sudo loginctl enable-linger $USER";

export function factBlockers(
  name: string,
  facts: TargetFacts,
  neededBytes: number,
  install = installCommand(serverVersion()),
): MoveBlocker[] {
  const blockers: MoveBlocker[] = [];
  const add = (text: string, fix?: string): void => {
    blockers.push(fix === undefined ? on(text) : { ...on(text), fix });
  };
  const mac = facts.platform === "darwin";
  if (facts.platform !== "linux" && facts.platform !== "darwin")
    add(`${name} runs ${facts.platform}. The main device must run Linux or macOS.`);
  if (major(facts.node) < 24)
    add(
      `${name} has Node ${facts.node}. Maru needs Node 24 or newer.`,
      mac ? "brew install node@24" : "nvm install 24 && nvm alias default 24",
    );
  if (facts.tmux === null || older(facts.tmux, [3, 2]))
    add(
      `${name} needs tmux 3.2 or newer.`,
      mac ? "brew install tmux" : "sudo apt install tmux",
    );
  if (facts.freeBytes < neededBytes)
    add(`${name} has ${gib(facts.freeBytes)} free. The move needs ${gib(neededBytes)}.`);
  if (facts.protocol !== PROTOCOL_VERSION || facts.schema < SCHEMA_VERSION)
    add(
      `Maru on ${name} is another version. Install the same line there, then check again.`,
      install,
    );
  if (facts.holds === "primary")
    add(`${name} already holds a main device with its own data. Maru never overwrites it.`);
  if (facts.holds === "joined")
    add(`${name} runs as a joined device. Moving to a joined device is not built yet.`);
  return blockers;
}

export function lostSecretNames(
  db: DatabaseSync,
  ids: readonly string[],
): string[] {
  return ids.map((secret) => {
    const hook = /^hook:(.+)$/.exec(secret)?.[1];
    if (hook !== undefined)
      return `hook ${nameOf(db, "SELECT name AS n FROM hooks WHERE id = ?", hook) ?? hook}`;
    const connection = /^connection\/(.+)$/.exec(secret)?.[1];
    if (connection !== undefined)
      return `connection ${nameOf(db, "SELECT label AS n FROM connections WHERE id = ?", connection) ?? connection}`;
    const account = nameOf(
      db,
      "SELECT label AS n FROM accounts WHERE id = ?",
      secret,
    );
    return account === null ? secret : `account ${account}`;
  });
}

function nameOf(db: DatabaseSync, sql: string, key: string): string | null {
  const value = db.prepare(sql).get(key)?.n;
  return typeof value === "string" ? value : null;
}

async function directoryBytes(path: string): Promise<number> {
  let total = 0;
  for (const entry of await readdir(path, { withFileTypes: true })) {
    const full = join(path, entry.name);
    if (entry.isDirectory()) total += await directoryBytes(full);
    else if (entry.isFile()) total += (await lstat(full)).size;
  }
  return total;
}

function major(version: string): number {
  return Number(/^v?(\d+)/.exec(version)?.[1] ?? 0);
}

function older(version: string, minimum: readonly [number, number]): boolean {
  const [, a = "0", b = "0"] = /^(\d+)\.(\d+)/.exec(version) ?? [];
  return (
    Number(a) < minimum[0] ||
    (Number(a) === minimum[0] && Number(b) < minimum[1])
  );
}

function gib(bytes: number): string {
  return `${(bytes / GIB).toFixed(1)} GB`;
}

function on(text: string): MoveBlocker {
  return { on: "target", text };
}
