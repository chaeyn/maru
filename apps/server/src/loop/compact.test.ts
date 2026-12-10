import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { isPlainObject } from "@chaeyn/maru-protocol";
import { createBot, listBots } from "../bots/bots.js";
import { insertMessage, readConversationPage } from "../conversations/messages.js";
import { readTurnUsage } from "../conversations/turn-usage.js";
import { migrate, openDatabase } from "../db/database.js";
import { removeTempDirs, tempDatabaseFile } from "../db/temp-database.test-util.js";
import { Hub } from "../protocol/hub.js";
import type { FailureClass, ModelEvent, ModelRequest, Provider, ProviderAccount, Stop } from "../providers/index.js";
import type { SecretStore } from "../secrets/store.js";
import { searchHistory } from "../tools/history.js";
import { provisionBotFolder } from "../bots/files.js";
import { readSoul } from "../bots/soul.js";
import { settleSoulWork } from "../bots/soul-fast.js";
import { applyTaskUpdate } from "../models/tasks.js";
import { updateSettings } from "../settings/settings.js";
import { SUMMARY_SECTIONS } from "./compact.js";
import { readTokenUsage } from "../usage/tokens.js";
import { sendConversation, type LoopHost } from "./engine.js";

const NOW = "2026-01-02T03:04:05.000Z";
const SUMMARY = "Earlier turns covered the harbour.";
const SUMMARY_PREFACE = "Summarize this conversation so a different model can continue it.";
const ASK = "please reply with the word pong";
const dbs: DatabaseSync[] = [];

afterEach(() => {
  for (const db of dbs.splice(0)) db.close();
  removeTempDirs();
});

describe("compaction", () => {
  it("summarizes once near the window and keeps the recent message for both models", async () => {
    const db = open();
    const { conversationId } = seedPair(db);
    insertWindow(db);
    const oldSeq = insertOld(db, conversationId);
    const requests: ModelRequest[] = [];
    const summaries = { n: 0 };
    const host = makeHost(db, fallingBack(requests, summaries));
    const sent = sendConversation(host, { conversation: conversationId, id: "msg-1", text: ASK });
    await settle(db, sent.turn);

    const chats = requests.filter((request) => !isSummary(request));
    expect(summaries.n).toBe(1);
    expect(chats).toHaveLength(2);
    for (const chat of chats) {
      expect(chat.system ?? "").toContain(SUMMARY);
      const user = chat.messages.find((message) => message.role === "user");
      expect(user).toEqual({ role: "user", text: ASK });
      expect(JSON.stringify(chat)).not.toContain("lighthouse-token");
    }
    const page = readConversationPage(db, { conversation: conversationId });
    expect(page.messages.some((message) => message.kind === "user" && message.text.includes("lighthouse-token"))).toBe(true);
    const found = searchHistory(db, conversationId, "lighthouse-token", 5);
    expect(found.status).toBe("done");
    expect(found.text).toContain("lighthouse-token");
    const turn = page.turns.find((item) => item.id === sent.turn);
    expect(turn?.state).toBe("done");
    expect(turn?.attempts.at(-1)).toMatchObject({ model: "model-b", outcome: "answered" });
    expect(summaryRow(db, conversationId)).toEqual({
      context_summary: SUMMARY,
      summarized_through_seq: oldSeq,
    });
  });

  it("stores the summary call as a compaction row of the bot, apart from the turn's own usage", async () => {
    const db = open();
    const { conversationId } = seedOne(db);
    insertWindow(db);
    insertOld(db, conversationId);
    const host = makeHost(db, {
      wire: "messages",
      models: () => Promise.resolve({ models: [], builtIn: false }),
      stream: (request) =>
        isSummary(request)
          ? events([{ type: "text", text: SUMMARY }, { type: "usage", input: 900, output: 40, cacheRead: null, cacheWrite: null }, done("end")])
          : events([{ type: "text", text: "pong" }, { type: "usage", input: 300, output: 2, cacheRead: 250, cacheWrite: 0 }, done("end")]),
      classify: () => failure("network", "stop", "failed"),
    });
    const sent = sendConversation(host, { conversation: conversationId, id: "msg-1", text: ASK });
    await settle(db, sent.turn);

    expect(db.prepare("SELECT kind, turn_id, bot_id, conversation_id, model, input, output, cache_read FROM model_usage ORDER BY id").all()).toEqual([
      { kind: "compaction", turn_id: null, bot_id: "bot-1", conversation_id: conversationId, model: "model-a", input: 900, output: 40, cache_read: null },
      { kind: "chat", turn_id: sent.turn, bot_id: "bot-1", conversation_id: conversationId, model: "model-a", input: 300, output: 2, cache_read: 250 },
    ]);
    const turn = readConversationPage(db, { conversation: conversationId }).turns.find((item) => item.id === sent.turn);
    expect(turn?.usage).toEqual({ input: 300, cacheRead: 250, cacheWrite: 0, output: 2, reports: 1 });
    const day = readTokenUsage(db, "2026-01-02T00:00:00.000Z", new Date(NOW)).rows;
    expect(day.map((row) => [row.kind, row.calls, row.input, row.output])).toEqual([
      ["compaction", 1, 900, 40],
      ["chat", 1, 300, 2],
    ]);
  });

  it("counts Korean text as one token per character, and English text as before", async () => {
    for (const [text, folds] of [
      ["가".repeat(1_800), 1],
      ["h".repeat(1_800), 0],
    ] as const) {
      const db = open();
      const { conversationId } = seedOne(db);
      db.prepare(
        `INSERT INTO models (account_id, model_id, name, effort_levels, context_size, fetched_at)
         VALUES ('acct-1', 'model-a', 'Model A', '[]', 2000, ?)`,
      ).run(NOW);
      insertMessage(db, {
        id: "old-long",
        conversationId,
        kind: "user",
        authorBotId: null,
        turnId: null,
        text,
        data: {},
        createdAt: NOW,
        unread: false,
      });
      const requests: ModelRequest[] = [];
      const summaries = { n: 0 };
      const provider: Provider = {
        wire: "messages",
        models: () => Promise.resolve({ models: [], builtIn: false }),
        stream: (request) => {
          requests.push(request);
          if (!isSummary(request)) return answer("pong");
          summaries.n += 1;
          return summaryAnswer();
        },
        classify: () => failure("network", "stop", "failed"),
      };
      const sent = sendConversation(makeHost(db, provider), { conversation: conversationId, id: "msg-1", text: ASK });
      await settle(db, sent.turn);
      expect(summaries.n).toBe(folds);
      const chat = requests.find((request) => !isSummary(request));
      expect((chat?.system ?? "").includes(SUMMARY)).toBe(folds === 1);
      expect(chat?.messages.length).toBe(folds === 1 ? 1 : 2);
    }
  });

  it("compacts once after context too long and retries the same model", async () => {
    const db = open();
    const { conversationId } = seedOne(db);
    const oldSeq = insertOld(db, conversationId);
    const requests: ModelRequest[] = [];
    const summaries = { n: 0 };
    const host = makeHost(db, tooLongThenPong(requests, summaries));
    const sent = sendConversation(host, { conversation: conversationId, id: "msg-1", text: ASK });
    await settle(db, sent.turn);

    const chats = requests.filter((request) => !isSummary(request));
    expect(summaries.n).toBe(1);
    expect(chats).toHaveLength(2);
    const second = chats[1];
    if (second === undefined) throw new Error("missing retry");
    expect(second.system ?? "").toContain(SUMMARY);
    const user = second.messages.find((message) => message.role === "user");
    expect(user).toEqual({ role: "user", text: ASK });
    expect(JSON.stringify(second)).not.toContain("lighthouse-token");
    const page = readConversationPage(db, { conversation: conversationId });
    expect(page.messages.some((message) => message.kind === "user" && message.text.includes("lighthouse-token"))).toBe(true);
    expect(page.turns.find((item) => item.id === sent.turn)?.state).toBe("done");
    expect(summaryRow(db, conversationId)).toEqual({
      context_summary: SUMMARY,
      summarized_through_seq: oldSeq,
    });
  });

  it("proposes SOUL changes from the folded history after compaction", async () => {
    const db = open();
    const { conversationId } = seedOne(db);
    const dataDir = mkdtempSync(join(tmpdir(), "maru-compact-soul-"));
    try {
      await provisionBotFolder(dataDir, "bot-1", "Bot", "Do chores.");
      applyTaskUpdate(db, { tier: "fast", model: { account: "acct-1", model: "model-a" } });
      insertOld(db, conversationId);
      const requests: ModelRequest[] = [];
      const base = tooLongThenPong(requests, { n: 0 });
      const provider: Provider = {
        ...base,
        stream: (request) =>
          (request.system ?? "").startsWith("You keep a bot's SOUL current")
            ? answer(JSON.stringify({ proposals: [{ section: "outputs", text: "- Reports go in the reports folder." }] }))
            : base.stream(request, accountFor(), { fetch: () => Promise.reject(new Error("no")) }),
      };
      const host = { ...makeHost(db, provider), dataDir };
      const sent = sendConversation(host, { conversation: conversationId, id: "msg-1", text: ASK });
      await settle(db, sent.turn);
      await settleSoulWork();
      const soul = readSoul({ db, hub: host.hub, now: host.now, dataDir }, "bot-1");
      expect(soul.sections.outputs).toBe("- Reports go in the reports folder.");
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  });

  const http = { id: "acct-1", baseUrl: "https://example.test/v1", apiKey: "test-key" } as const;
  it.each<readonly [string, ProviderAccount]>([
    ["messages", { ...http, provider: "anthropic", wire: "messages" }],
    ["responses", { ...http, provider: "openai", wire: "responses" }],
    ["chat-completions", { ...http, provider: "openai-compatible", wire: "chat-completions" }],
    ["agent (Claude Agent SDK)", { id: "acct-1", provider: "claude", wire: "agent", sdk: { apiKey: "test-key" } }],
    ["agent (Antigravity)", { id: "acct-1", provider: "antigravity", wire: "agent" }],
  ])(
    "folds a history over the history budget on the %s wire although the model window is far larger",
    async (_wire, account) => {
      const db = open();
      const { conversationId } = seedOne(db);
      insertModelWindow(db, 1_000_000);
      updateSettings(db, { key: "budget-1", historyTokens: 10_000 }, NOW);
      for (let index = 1; index <= 6; index += 1) insertUser(db, conversationId, `exchange-${String(index)} ${"h".repeat(8_000)}`);
      const requests: ModelRequest[] = [];
      const summaries = { n: 0 };
      const host = makeHost(db, pongs(requests, summaries), account);

      const first = sendConversation(host, { conversation: conversationId, id: "msg-1", text: ASK });
      await settle(db, first.turn);
      expect(summaries.n).toBe(1);
      const chat = requests.filter((request) => !isSummary(request)).at(-1);
      const sent = JSON.stringify(chat?.messages ?? []);
      expect(chat?.system ?? "").toContain(SUMMARY);
      expect(sent).toContain("exchange-6");
      expect(sent).toContain("exchange-5");
      expect(sent).not.toContain("exchange-4");
      expect(sent.length).toBeLessThan(10_000 * 4);

      const second = sendConversation(host, { conversation: conversationId, id: "msg-2", text: "and again" });
      await settle(db, second.turn);
      expect(summaries.n).toBe(1);
    },
  );

  it("folds at the default history budget of 160,000 tokens on a 1,000,000-token model", async () => {
    for (const [chars, folds] of [
      [150_000 * 4, false],
      [170_000 * 4, true],
    ] as const) {
      const db = open();
      const { conversationId } = seedOne(db);
      insertModelWindow(db, 1_000_000);
      for (let index = 1; index <= 4; index += 1) insertUser(db, conversationId, `part-${String(index)} ${"h".repeat(chars / 4)}`);
      const requests: ModelRequest[] = [];
      const summaries = { n: 0 };
      const sent = sendConversation(makeHost(db, pongs(requests, summaries)), { conversation: conversationId, id: "msg-1", text: ASK });
      await settle(db, sent.turn);
      expect(summaries.n > 0).toBe(folds);
      expect((summaryRow(db, conversationId) as { context_summary: string | null }).context_summary !== null).toBe(folds);
    }
  });

  it("reads every folded message in chunks and merges them into the fixed template", async () => {
    const db = open();
    const { conversationId } = seedOne(db);
    insertUser(db, conversationId, `first fact-early-harbour ${"h".repeat(100_000)}`);
    for (let index = 2; index <= 4; index += 1) insertUser(db, conversationId, `filler-${String(index)} ${"h".repeat(100_000)}`);
    insertUser(db, conversationId, "last fact-late-lantern");
    const requests: ModelRequest[] = [];
    const summaries = { n: 0 };
    const sent = sendConversation(makeHost(db, tooLongThenTemplate(requests, summaries)), {
      conversation: conversationId,
      id: "msg-1",
      text: ASK,
    });
    await settle(db, sent.turn);

    const calls = requests.filter(isSummary);
    expect(calls.length).toBeGreaterThan(2);
    for (const call of calls) {
      expect(call.maxTokens).toBeGreaterThanOrEqual(1024);
      expect(call.maxTokens).toBeLessThanOrEqual(4096);
      expect(call.messages.map((message) => message.text).join("").length).toBeLessThanOrEqual(120_000);
    }
    const folded = calls.map((call) => JSON.stringify(call.messages)).join("");
    expect(folded).toContain("fact-early-harbour");
    expect(folded).toContain("fact-late-lantern");
    const stored = summaryRow(db, conversationId) as { context_summary: string };
    expect(stored.context_summary).toContain("fact-early-harbour");
    expect(stored.context_summary).toContain("fact-late-lantern");
    expect(headings(stored.context_summary)).toEqual(SUMMARY_SECTIONS.map((section) => `## ${section}`));
    expect(headings(calls[0]?.system ?? "")).toEqual(SUMMARY_SECTIONS.map((section) => `## ${section}`));
    expect(readTurnUsage(db, sent.turn)).toMatchObject({ reports: calls.length, input: calls.length * 100, output: calls.length * 10 });
  });

  it("does not summarize a one-message conversation that is already too long", async () => {
    const db = open();
    const { conversationId } = seedOne(db);
    const requests: ModelRequest[] = [];
    const summaries = { n: 0 };
    const host = makeHost(db, alwaysTooLong(requests, summaries));
    const sent = sendConversation(host, { conversation: conversationId, id: "msg-1", text: "hi" });
    await settle(db, sent.turn);

    expect(summaries.n).toBe(0);
    expect(requests.some((request) => isSummary(request))).toBe(false);
    const page = readConversationPage(db, { conversation: conversationId });
    expect(page.turns.find((item) => item.id === sent.turn)?.state).toBe("error");
    expect(page.messages.some((message) => message.kind === "user" && message.text === "hi")).toBe(true);
    expect(summaryRow(db, conversationId)).toEqual({ context_summary: null, summarized_through_seq: null });
  });
});

function fallingBack(requests: ModelRequest[], summaries: { n: number }): Provider {
  return {
    wire: "messages",
    models: () => Promise.resolve({ models: [], builtIn: false }),
    stream: (request) => {
      requests.push(request);
      if (isSummary(request)) {
        summaries.n += 1;
        return summaryAnswer();
      }
      if (request.model === "model-a") throw new Error("denied");
      return answer("pong");
    },
    classify: () => failure("auth", "skip", "denied"),
  };
}

function tooLongThenPong(requests: ModelRequest[], summaries: { n: number }): Provider {
  let chats = 0;
  return {
    wire: "messages",
    models: () => Promise.resolve({ models: [], builtIn: false }),
    stream: (request) => {
      requests.push(request);
      if (isSummary(request)) {
        summaries.n += 1;
        return summaryAnswer();
      }
      chats += 1;
      if (chats === 1) return events([{ type: "text", text: "no" }, done("context_window")]);
      return answer("pong");
    },
    classify: (error) =>
      isPlainObject(error) && error.stop === "context_window"
        ? failure("context_too_long", "compact", "too long")
        : failure("network", "stop", "failed"),
  };
}

function alwaysTooLong(requests: ModelRequest[], summaries: { n: number }): Provider {
  return {
    wire: "messages",
    models: () => Promise.resolve({ models: [], builtIn: false }),
    stream: (request) => {
      requests.push(request);
      if (isSummary(request)) {
        summaries.n += 1;
        return summaryAnswer();
      }
      return events([done("context_window")]);
    },
    classify: (error) =>
      isPlainObject(error) && error.stop === "context_window"
        ? failure("context_too_long", "compact", "too long")
        : failure("network", "stop", "failed"),
  };
}

function tooLongThenTemplate(requests: ModelRequest[], summaries: { n: number }): Provider {
  let chats = 0;
  return {
    wire: "messages",
    models: () => Promise.resolve({ models: [], builtIn: false }),
    stream: (request) => {
      requests.push(request);
      if (isSummary(request)) {
        summaries.n += 1;
        const facts = [...new Set(JSON.stringify(request.messages).match(/fact-[a-z]+-[a-z]+/g) ?? [])];
        const text = SUMMARY_SECTIONS.map((section) =>
          section === "Names and ids" ? `## ${section}\n${facts.join(", ") || "None."}` : `## ${section}\nNone.`,
        ).join("\n");
        return events([
          { type: "text", text },
          { type: "usage", input: 100, output: 10, cacheRead: null, cacheWrite: null },
          done("end"),
        ]);
      }
      chats += 1;
      if (chats === 1) return events([done("context_window")]);
      return answer("pong");
    },
    classify: (error) =>
      isPlainObject(error) && error.stop === "context_window"
        ? failure("context_too_long", "compact", "too long")
        : failure("network", "stop", "failed"),
  };
}

function headings(text: string): string[] {
  return text.split("\n").filter((line) => line.startsWith("## "));
}

function isSummary(request: ModelRequest): boolean {
  return (request.system ?? "").startsWith(SUMMARY_PREFACE);
}

function summaryAnswer(): AsyncIterable<ModelEvent> {
  return events([{ type: "text", text: SUMMARY }, done("end")]);
}

function answer(body: string): AsyncIterable<ModelEvent> {
  return events([{ type: "text", text: body }, done("end")]);
}

function done(stop: Stop): ModelEvent {
  return { type: "done", stop, rawStop: stop, refusal: "", output: [], error: undefined };
}

function events(list: readonly ModelEvent[]): AsyncIterable<ModelEvent> {
  return {
    [Symbol.asyncIterator]() {
      let index = 0;
      return {
        next(): Promise<IteratorResult<ModelEvent>> {
          const value = list[index];
          if (value === undefined) return Promise.resolve({ done: true, value: undefined });
          index += 1;
          return Promise.resolve({ done: false, value });
        },
      };
    },
  };
}

function failure(kind: FailureClass["failure"], action: FailureClass["action"], message: string): FailureClass {
  return { failure: kind, action, retryAfterSeconds: null, message };
}

function open(): DatabaseSync {
  const db = openDatabase(tempDatabaseFile());
  dbs.push(db);
  migrate(db);
  return db;
}

function insertAccount(db: DatabaseSync, id: string, label: string): void {
  db.prepare(
    `INSERT INTO accounts (
      id, provider, kind, label, base_url, status, skip_until, model_list_state, model_list_error, error
    ) VALUES (?, 'anthropic', 'api-key', ?, NULL, 'unknown', NULL, 'stale', NULL, NULL)`,
  ).run(id, label);
}

function seedPair(db: DatabaseSync): { conversationId: string } {
  insertAccount(db, "acct-1", "Work");
  insertAccount(db, "acct-2", "Backup");
  createBot(
    db,
    {
      id: "bot-1",
      name: "Bot",
      chain: [
        { account: "acct-1", model: "model-a" },
        { account: "acct-2", model: "model-b" },
      ],
    },
    NOW,
  );
  return conversationOf(db);
}

function seedOne(db: DatabaseSync): { conversationId: string } {
  insertAccount(db, "acct-1", "Work");
  createBot(db, { id: "bot-1", name: "Bot", chain: [{ account: "acct-1", model: "model-a" }] }, NOW);
  return conversationOf(db);
}

function conversationOf(db: DatabaseSync): { conversationId: string } {
  const conversation = listBots(db).conversations[0];
  if (conversation === undefined) throw new Error("no conversation");
  return { conversationId: conversation.id };
}

function insertWindow(db: DatabaseSync): void {
  db.prepare(
    `INSERT INTO models (account_id, model_id, name, effort_levels, context_size, fetched_at)
     VALUES ('acct-1', 'model-a', 'Model A', '[]', 30, ?)`,
  ).run(NOW);
}

function insertOld(db: DatabaseSync, conversationId: string): number {
  const message = insertMessage(db, {
    id: "old-harbour",
    conversationId,
    kind: "user",
    authorBotId: null,
    turnId: null,
    text: `lighthouse-token ${"h".repeat(4_000)}`,
    data: {},
    createdAt: NOW,
    unread: false,
  });
  return message.seq;
}

function pongs(requests: ModelRequest[], summaries: { n: number }): Provider {
  return {
    wire: "messages",
    models: () => Promise.resolve({ models: [], builtIn: false }),
    stream: (request) => {
      requests.push(request);
      if (!isSummary(request)) return answer("pong");
      summaries.n += 1;
      return summaryAnswer();
    },
    classify: () => failure("network", "stop", "failed"),
  };
}

function insertModelWindow(db: DatabaseSync, size: number): void {
  db.prepare(
    `INSERT INTO models (account_id, model_id, name, effort_levels, context_size, fetched_at)
     VALUES ('acct-1', 'model-a', 'Model A', '[]', ?, ?)`,
  ).run(size, NOW);
}

function insertUser(db: DatabaseSync, conversationId: string, text: string): void {
  insertMessage(db, {
    id: `old-${text.split(" ")[0] ?? ""}`,
    conversationId,
    kind: "user",
    authorBotId: null,
    turnId: null,
    text,
    data: {},
    createdAt: NOW,
    unread: false,
  });
}

function makeHost(db: DatabaseSync, provider: Provider, account: ProviderAccount = accountFor()): LoopHost {
  return {
    db,
    hub: new Hub(db),
    secrets: memorySecrets(),
    fetch: () => Promise.reject(new Error("fetch was not used")),
    now: () => new Date(NOW),
    loadProvider: () => Promise.resolve({ provider, account }),
    tools: [{ name: "search", description: "Look things up", parameters: { type: "object" } }],
  };
}

function accountFor(): ProviderAccount {
  return { id: "acct-1", provider: "anthropic", wire: "messages", baseUrl: "https://example.test/v1", apiKey: "test-key" };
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

function summaryRow(db: DatabaseSync, conversationId: string): unknown {
  return db.prepare("SELECT context_summary, summarized_through_seq FROM conversations WHERE id = ?").get(conversationId);
}

async function settle(db: DatabaseSync, turnId: string): Promise<void> {
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline) {
    const row = db.prepare("SELECT status FROM turns WHERE id = ?").get(turnId);
    if (row === undefined) throw new Error(`missing turn ${turnId}`);
    const status = row.status;
    if (status !== "running" && status !== "queued") return;
    await new Promise((resolve) => {
      setTimeout(resolve, 5);
    });
  }
  throw new Error(`turn ${turnId} did not finish`);
}
