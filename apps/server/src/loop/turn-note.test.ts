import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { createBot, listBots } from "../bots/bots.js";
import { provisionBotFolder } from "../bots/files.js";
import { soulFile } from "../bots/soul.js";
import { migrate, openDatabase } from "../db/database.js";
import { removeTempDirs, tempDatabaseFile } from "../db/temp-database.test-util.js";
import { Hub } from "../protocol/hub.js";
import { BotEndedTurn, type ModelEvent, type ModelRequest, type Provider, type ProviderAccount } from "../providers/index.js";
import type { SecretStore } from "../secrets/store.js";
import { hushRoutineTurn, sendConversation, type LoopHost } from "./engine.js";

const NOW = "2026-01-02T03:04:05.000Z";
const dbs: DatabaseSync[] = [];
const dirs: string[] = [];

afterEach(() => {
  for (const db of dbs.splice(0)) db.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  removeTempDirs();
});

describe("the per-turn note", () => {
  it("keeps the system prompt the same when the SOUL's ongoing work changes, and sends the ongoing work as the note", async () => {
    const { host, conversationId, dataDir } = await setup();
    writeSoul(dataDir, "Plans releases.", "- Draft the launch plan.");
    const requests: ModelRequest[] = [];
    const provider = answering(requests);

    const first = sendConversation(withProvider(host, provider), { conversation: conversationId, id: "msg-1", text: "hello" });
    await settle(host.db, first.turn);
    writeSoul(dataDir, "Plans releases.", "- Review the launch plan with the team.");
    const second = sendConversation(withProvider(host, provider), { conversation: conversationId, id: "msg-2", text: "again" });
    await settle(host.db, second.turn);

    const [one, two] = requests;
    expect(one?.system).toBeDefined();
    expect(two?.system).toBe(one?.system);
    expect(one?.system).toContain("Plans releases.");
    expect(one?.system).not.toContain("Draft the launch plan");
    expect(one?.note).toContain("Draft the launch plan");
    expect(two?.note).toContain("Review the launch plan with the team");
    expect(JSON.stringify(two?.messages)).not.toContain("Draft the launch plan");
  });
});

describe("a turn the bot ends itself", () => {
  it("stops the model call with a reason that tells the wire the bot ended the turn", async () => {
    const { host, conversationId } = await setup();
    const reasons: unknown[] = [];
    const calls: ModelRequest[] = [];
    const provider: Provider = {
      wire: "messages",
      models: () => Promise.resolve({ models: [], builtIn: false }),
      stream: (request) => {
        calls.push(request);
        return waitForAbort(request, reasons);
      },
      classify: () => ({ failure: "cancelled", action: "stop", retryAfterSeconds: null, message: "stopped" }),
    };
    const bound = withProvider(host, provider);
    const sent = sendConversation(bound, { conversation: conversationId, id: "msg-1", text: "hello" });
    await waitUntil(() => calls.length === 1);
    hushRoutineTurn(bound, sent.turn);
    await waitUntil(() => reasons.length === 1);
    expect(reasons[0]).toBeInstanceOf(BotEndedTurn);
  });
});

const ACCOUNT: ProviderAccount = { id: "acct-1", provider: "anthropic", wire: "messages", baseUrl: "https://example.test/v1", apiKey: "test-key" };

function waitForAbort(request: ModelRequest, reasons: unknown[]): AsyncIterable<ModelEvent> {
  return {
    [Symbol.asyncIterator]() {
      return {
        next(): Promise<IteratorResult<ModelEvent>> {
          return new Promise((resolve) => {
            const signal = request.signal;
            const stop = (): void => {
              reasons.push(signal?.reason);
              resolve({ done: false, value: { type: "done", stop: "error", rawStop: "cancelled", refusal: "", output: [], error: undefined } });
            };
            if (signal?.aborted === true) stop();
            else signal?.addEventListener("abort", stop, { once: true });
          });
        },
      };
    },
  };
}

function withProvider(host: LoopHost, provider: Provider): LoopHost {
  return { ...host, loadProvider: () => Promise.resolve({ provider, account: ACCOUNT }) };
}

function answering(requests: ModelRequest[]): Provider {
  return {
    wire: "messages",
    models: () => Promise.resolve({ models: [], builtIn: false }),
    stream: (request) => {
      requests.push(request);
      const list: ModelEvent[] = [
        { type: "text", text: "pong" },
        { type: "done", stop: "end", rawStop: "end", refusal: "", output: [], error: undefined },
      ];
      return {
        [Symbol.asyncIterator]() {
          let index = 0;
          return {
            next(): Promise<IteratorResult<ModelEvent>> {
              const value = list[index];
              index += 1;
              return Promise.resolve(value === undefined ? { done: true, value: undefined } : { done: false, value });
            },
          };
        },
      };
    },
    classify: () => ({ failure: "network", action: "stop", retryAfterSeconds: null, message: "failed" }),
  };
}

async function setup(): Promise<{ host: LoopHost; conversationId: string; dataDir: string }> {
  const db = openDatabase(tempDatabaseFile());
  dbs.push(db);
  migrate(db);
  db.prepare(
    `INSERT INTO accounts (id, provider, kind, label, base_url, status, skip_until, model_list_state, model_list_error, error)
     VALUES ('acct-1', 'anthropic', 'api-key', 'Work', NULL, 'unknown', NULL, 'stale', NULL, NULL)`,
  ).run();
  createBot(db, { id: "bot-1", name: "Bot", chain: [{ account: "acct-1", model: "model-a" }] }, NOW);
  const conversation = listBots(db).conversations[0];
  if (conversation === undefined) throw new Error("no conversation");
  const dataDir = mkdtempSync(join(tmpdir(), "maru-turn-note-"));
  dirs.push(dataDir);
  await provisionBotFolder(dataDir, "bot-1", "Bot", "Do chores.");
  const host: LoopHost = {
    db,
    hub: new Hub(db),
    secrets: memorySecrets(),
    fetch: () => Promise.reject(new Error("fetch was not used")),
    now: () => new Date(NOW),
    dataDir,
    tools: [{ name: "search", description: "Look things up", parameters: { type: "object" } }],
  };
  return { host, conversationId: conversation.id, dataDir };
}

function writeSoul(dataDir: string, role: string, ongoing: string): void {
  writeFileSync(soulFile(dataDir, "bot-1"), `## Role\n${role}\n\n## Ongoing work\n${ongoing}\n`);
}

async function settle(db: DatabaseSync, turnId: string): Promise<void> {
  await waitUntil(() => {
    const row = db.prepare("SELECT status FROM turns WHERE id = ?").get(turnId);
    return row !== undefined && row.status !== "running" && row.status !== "queued";
  });
}

async function waitUntil(check: () => boolean): Promise<void> {
  const deadline = Date.now() + 3000;
  while (!check()) {
    if (Date.now() > deadline) throw new Error("timed out");
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

function memorySecrets(): SecretStore {
  return {
    filePath: "memory",
    source: () => "unlock",
    locked: () => false,
    reason: () => "",
    put: () => Promise.resolve(),
    get: () => Promise.resolve(null),
    delete: () => Promise.resolve(),
    ids: () => Promise.resolve([]),
    unlock: () => Promise.resolve(),
    close: () => Promise.resolve(),
  };
}
