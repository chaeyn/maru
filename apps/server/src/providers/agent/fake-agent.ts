import { spawn, type ChildProcess } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";
import { join } from "node:path";

type Pending = {
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
};

class RpcError extends Error {
  readonly code: number;
  readonly data: unknown;
  constructor(code: number, message: string, data?: unknown) {
    super(message);
    this.name = "RpcError";
    this.code = code;
    this.data = data;
  }
}

class Peer {
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private readonly output: Writable;
  private readonly onRequest: (
    method: string,
    params: unknown,
  ) => Promise<unknown>;
  private readonly onNotify: (method: string, params: unknown) => void;

  constructor(
    input: Readable,
    output: Writable,
    onRequest: (method: string, params: unknown) => Promise<unknown>,
    onNotify: (method: string, params: unknown) => void,
  ) {
    this.output = output;
    this.onRequest = onRequest;
    this.onNotify = onNotify;
    const lines = createInterface({ input });
    lines.on("line", (line) => {
      if (line.trim() === "") return;
      let message: unknown;
      try {
        message = JSON.parse(line) as unknown;
      } catch {
        return;
      }
      this.receive(message);
    });
    lines.on("close", () => {
      this.fail(new Error("the other side closed the stream"));
    });
  }

  request(method: string, params: unknown): Promise<unknown> {
    const id = this.nextId;
    this.nextId += 1;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.write({ jsonrpc: "2.0", id, method, params });
    });
  }

  notify(method: string, params: unknown): void {
    this.write({ jsonrpc: "2.0", method, params });
  }

  fail(error: Error): void {
    for (const pending of this.pending.values()) pending.reject(error);
    this.pending.clear();
  }

  private write(message: unknown): void {
    if (!this.output.writable) return;
    this.output.write(`${JSON.stringify(message)}\n`);
  }

  private receive(message: unknown): void {
    if (!isRecord(message)) return;
    const method =
      typeof message["method"] === "string" ? message["method"] : undefined;
    const id = typeof message["id"] === "number" ? message["id"] : undefined;
    if (method !== undefined) {
      if (id === undefined) {
        this.onNotify(method, message["params"]);
        return;
      }
      this.onRequest(method, message["params"]).then(
        (result) => {
          this.write({ jsonrpc: "2.0", id, result: result ?? null });
        },
        (error: unknown) => {
          const code = error instanceof RpcError ? error.code : -32603;
          const text =
            error instanceof Error ? error.message : "the request failed";
          const data =
            error instanceof RpcError && error.data !== undefined
              ? { data: error.data }
              : {};
          this.write({
            jsonrpc: "2.0",
            id,
            error: { code, message: text, ...data },
          });
        },
      );
      return;
    }
    if (id === undefined) return;
    const pending = this.pending.get(id);
    if (pending === undefined) return;
    this.pending.delete(id);
    const error = message["error"];
    if (error === undefined) {
      pending.resolve(message["result"]);
      return;
    }
    const code =
      isRecord(error) && typeof error["code"] === "number"
        ? error["code"]
        : -32603;
    const text =
      isRecord(error) && typeof error["message"] === "string"
        ? error["message"]
        : "error";
    pending.reject(new RpcError(code, text));
  }
}

type Session = { mcp: Peer; child: ChildProcess; abort: AbortController };

const fakeDir = process.env.MARU_FAKE_DIR;
if (fakeDir !== undefined && fakeDir.length > 0)
  writeFileSync(join(fakeDir, "pid"), String(process.pid));

const sessions = new Map<string, Session>();
const children: ChildProcess[] = [];
let nextSession = 1;

const client = new Peer(
  process.stdin,
  process.stdout,
  (method, params) => handle(method, params),
  (method, params) => {
    if (method !== "session/cancel") return;
    const sessionId = readText(params, "sessionId");
    if (sessionId === undefined) return;
    sessions.get(sessionId)?.abort.abort();
  },
);

function authStatus(): unknown {
  const state = authState();
  if (state !== "authenticated") return { state };
  return {
    state: "authenticated",
    accounts: [
      { _meta: { claudeCode: { kind: "account", plan: "synthetic" } } },
    ],
  };
}

function authState(): string {
  if (fakeDir === undefined || fakeDir.length === 0) return "authenticated";
  try {
    const line =
      readFileSync(join(fakeDir, "auth"), "utf8")
        .split(/\r?\n/, 1)[0]
        ?.trim() ?? "";
    return line.length > 0 ? line : "authenticated";
  } catch {
    return "authenticated";
  }
}

const NEVER = new Promise<never>(() => undefined);

async function handle(method: string, params: unknown): Promise<unknown> {
  if (method === "initialize" && authState() === "silent") return NEVER;
  if (method === "auth/status" && authState() === "hang") return NEVER;
  if (method === "initialize") {
    return {
      protocolVersion: 1,
      agentInfo: {
        name: "@agentclientprotocol/claude-agent-acp",
        version: "0.108.1",
      },
      agentCapabilities:
        process.env.MARU_FAKE_IMAGES === "0" ? {} : { promptCapabilities: { image: true } },
      authMethods: [],
    };
  }
  if (method === "auth/status") return authStatus();
  if (method === "session/new") return newSession(params);
  if (method === "session/set_config_option") return {};
  if (method === "session/prompt") return prompt(params);
  throw new RpcError(-32601, `fake agent has no ${method}`);
}

async function newSession(params: unknown): Promise<unknown> {
  const server = readList(params, "mcpServers")[0];
  const command = readText(server, "command");
  if (command === undefined)
    throw new RpcError(-32602, "the fake agent needs one stdio MCP server");
  const args = readList(server, "args").map((arg) =>
    typeof arg === "string" ? arg : "",
  );
  const env: Record<string, string> = {};
  for (const entry of readList(server, "env")) {
    const name = readText(entry, "name");
    const value = readText(entry, "value");
    if (name !== undefined) env[name] = value ?? "";
  }
  const child = spawn(command, args, {
    env: { ...process.env, ...env },
    stdio: ["pipe", "pipe", "ignore"],
  });
  children.push(child);
  const stdin = child.stdin;
  const stdout = child.stdout;
  const mcp = new Peer(
    stdout,
    stdin,
    () => Promise.reject(new RpcError(-32601, "the fake does not serve mcp")),
    () => undefined,
  );
  await mcp.request("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "fake", version: "0" },
  });
  mcp.notify("notifications/initialized", {});
  const sessionId = `synthetic-session-${String(nextSession)}`;
  nextSession += 1;
  sessions.set(sessionId, { mcp, child, abort: new AbortController() });
  return {
    sessionId,
    configOptions: [
      {
        id: "model",
        category: "model",
        type: "select",
        currentValue: "synthetic-claude",
        options: [{ value: "synthetic-claude", name: "synthetic-claude" }],
      },
    ],
  };
}

function say(sessionId: string, value: string): void {
  client.notify("session/update", {
    sessionId,
    update: {
      sessionUpdate: "agent_message_chunk",
      content: { type: "text", text: value },
    },
  });
}

async function callTool(
  session: Session,
  sessionId: string,
  name: string,
  args: Record<string, unknown>,
): Promise<void> {
  say(sessionId, "working");
  await pause();
  await session.mcp.request("tools/call", { name, arguments: args });
}

async function prompt(params: unknown): Promise<unknown> {
  const sessionId = readText(params, "sessionId") ?? "";
  const session = sessions.get(sessionId);
  if (session === undefined) throw new RpcError(-32602, "unknown session");
  const promptBlocks = readList(params, "prompt");
  recordJson("prompt.json", promptBlocks);
  const said = promptBlocks.map((block) => readText(block, "text") ?? "").join("\n");
  if (said.includes("MARU_FAKE_POLITE_LIMIT")) {
    for (let n = 0; n < 60; n += 1) {
      const answer = await session.mcp.request("tools/call", { name: "shell", arguments: { command: "printf x >> runs" } });
      if (readText(answer, "isError") === undefined && JSON.stringify(answer).includes('"isError":true')) break;
    }
    say(sessionId, "I stopped at the limit. Say continue to go on.");
    return { stopReason: "end_turn" };
  }
  if (said.includes("MARU_FAKE_LIMIT")) {
    for (let n = 0; n < 60; n += 1) {
      if (session.abort.signal.aborted) break;
      await session.mcp.request("tools/call", {
        name: "shell",
        arguments: { command: "printf x >> runs" },
      });
    }
    if (session.abort.signal.aborted) {
      if (fakeDir !== undefined)
        await writeFile(join(fakeDir, "cancel"), "cancel");
      return { stopReason: "cancelled" };
    }
    say(sessionId, "done");
    return { stopReason: "end_turn" };
  }
  if (said.includes("MARU_FAKE_WAIT")) {
    if (fakeDir !== undefined) await writeFile(join(fakeDir, "ready"), "ready");
    await new Promise<void>((resolve) => {
      if (session.abort.signal.aborted) {
        resolve();
        return;
      }
      session.abort.signal.addEventListener(
        "abort",
        () => {
          resolve();
        },
        { once: true },
      );
    });
    if (fakeDir !== undefined)
      await writeFile(join(fakeDir, "cancel"), "cancel");
    return { stopReason: "cancelled" };
  }
  const writing = /MARU_FAKE_SLOW_WRITE[ \t]+(\d+)/.exec(said);
  if (writing !== null) {
    client.notify("session/update", {
      sessionId,
      update: {
        sessionUpdate: "tool_call",
        toolCallId: "write-1",
        title: "mcp__maru__write",
        status: "pending",
        rawInput: {},
      },
    });
    await new Promise((resolve) => setTimeout(resolve, Number(writing[1])));
    await session.mcp.request("tools/call", {
      name: "write",
      arguments: { path: "slow.txt", content: "written" },
    });
    say(sessionId, "done");
    return { stopReason: "end_turn" };
  }
  if (said.includes("MARU_FAKE_STREAM")) {
    say(sessionId, "Hel");
    await new Promise((resolve) => setTimeout(resolve, 400));
    say(sessionId, "lo");
    return { stopReason: "end_turn" };
  }
  if (said.includes("MARU_FAKE_NARRATE")) {
    say(sessionId, "Reading it");
    await new Promise((resolve) => setTimeout(resolve, 400));
    await session.mcp.request("tools/call", { name: "read", arguments: { path: "note.txt" } });
    say(sessionId, "done");
    return { stopReason: "end_turn" };
  }
  if (said.includes("MARU_FAKE_THINK")) {
    for (let n = 0; n < 6; n += 1) {
      client.notify("session/update", {
        sessionId,
        update: {
          sessionUpdate: "agent_thought_chunk",
          content: { type: "text", text: "thinking " },
        },
      });
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    say(sessionId, "done");
    return { stopReason: "end_turn" };
  }
  if (said.includes("MARU_FAKE_PERMISSION")) {
    const answer = await client.request("session/request_permission", {
      sessionId,
      toolCall: { toolCallId: "bash-1", title: "Bash" },
      options: [
        { optionId: "allow", kind: "allow_once" },
        { optionId: "reject", kind: "reject_once" },
      ],
    });
    const optionId = readText(answer, "outcome", "optionId");
    if (optionId === "allow")
      await callTool(session, sessionId, "shell", {
        command: "touch builtin-ran",
      });
    say(sessionId, "done");
    return { stopReason: "end_turn" };
  }
  const rejected = jsonAfter(said, "MARU_FAKE_RATE_REJECT");
  if (rejected !== undefined) {
    throw new RpcError(-32603, "You've hit your usage limit", {
      errorKind: "rate_limit",
      rateLimit: rejected,
    });
  }
  const limit = jsonAfter(said, "MARU_FAKE_RATE_LIMIT");
  if (limit !== undefined) {
    client.notify("session/update", {
      sessionId,
      update: {
        sessionUpdate: "usage_update",
        used: 5,
        size: 200_000,
        _meta: { "_claude/rateLimit": limit },
      },
    });
  }
  const jobs = markers(said);
  let saidWorking = false;
  for (const job of jobs) {
    if (!saidWorking) {
      say(sessionId, "working");
      saidWorking = true;
    }
    const args =
      job.kind === "shell" ? { command: job.arg } : { path: job.arg };
    await pause();
    const answer = await session.mcp.request("tools/call", {
      name: job.kind === "shell" ? "shell" : "read",
      arguments: args,
    });
    recordTool(answer);
  }
  if (said.includes("MARU_FAKE_FAIL"))
    throw new RpcError(-32000, "Authentication required");
  say(sessionId, jobs.length === 0 ? "ok" : "done");
  return { stopReason: "end_turn", usage: { inputTokens: 4, outputTokens: 1 } };
}

function recordJson(name: string, value: unknown): void {
  if (fakeDir === undefined || fakeDir.length === 0) return;
  writeFileSync(join(fakeDir, name), JSON.stringify(value));
}

function recordTool(answer: unknown): void {
  if (fakeDir === undefined || fakeDir.length === 0) return;
  const path = join(fakeDir, "tools.json");
  let prior: unknown[] = [];
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as unknown;
    if (Array.isArray(parsed)) prior = parsed;
  } catch {
    prior = [];
  }
  prior.push(answer);
  writeFileSync(path, JSON.stringify(prior));
}

function jsonAfter(said: string, marker: string): unknown {
  const start = said.indexOf(`${marker} `);
  if (start === -1) return undefined;
  const line = said.slice(start + marker.length + 1).split("\n", 1)[0] ?? "";
  try {
    return JSON.parse(line) as unknown;
  } catch {
    return undefined;
  }
}

function pause(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 20);
  });
}

function markers(
  said: string,
): {
  readonly kind: "shell" | "read";
  readonly arg: string;
  readonly index: number;
}[] {
  const jobs: { kind: "shell" | "read"; arg: string; index: number }[] = [];
  for (const match of said.matchAll(/MARU_FAKE_SHELL[ \t]+([^\n]+)/g)) {
    if (match[1] !== undefined)
      jobs.push({ kind: "shell", arg: match[1], index: match.index });
  }
  for (const match of said.matchAll(/MARU_FAKE_READ[ \t]+([^\n]+)/g)) {
    if (match[1] !== undefined)
      jobs.push({ kind: "read", arg: match[1], index: match.index });
  }
  jobs.sort((left, right) => left.index - right.index);
  return jobs;
}

process.stdin.on("close", () => {
  for (const child of children) child.kill();
  process.exit(0);
});

function readText(value: unknown, ...keys: string[]): string | undefined {
  const found = readPath(value, keys);
  return typeof found === "string" ? found : undefined;
}

function readList(value: unknown, ...keys: string[]): unknown[] {
  const found = readPath(value, keys);
  return Array.isArray(found) ? found : [];
}

function readPath(value: unknown, keys: readonly string[]): unknown {
  let current = value;
  for (const key of keys) {
    if (!isRecord(current)) return undefined;
    current = current[key];
  }
  return current;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
