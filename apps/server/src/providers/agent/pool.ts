import { spawn, type ChildProcess } from "node:child_process";
import { chmod, mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  CLAUDE_ENGINE,
  ENGINES,
  claudeSessionFields,
} from "../../engines/index.js";
import {
  notInstalledText,
  resolveEngine,
  withBinDir,
} from "../../engines/resolve.js";
import type { UsageWindow } from "@chaeyn/maru-protocol";
import { MODEL_TOOLS } from "../../tools/catalog.js";
import type { AgentToolCall, AgentToolResult, ContentBlock, ModelRequest } from "../types.js";
import { AgentError, STEP_LIMIT_FAILURE } from "./error.js";
import { field, list, Peer, RpcError, text } from "./jsonrpc.js";
import { promptBlocks } from "./prompt.js";
import { STEP_LIMIT_NOTE } from "../../loop/step-limit.js";
import { CLAUDE_RATE_LIMIT_META, claudeUsageFromRateLimit } from "./usage.js";

const SOCKET_MODE = 0o600;

export const STATUS_TIMEOUT_MS = 15_000;

let statusTimeoutMs: number | null = null;

export function setAgentStatusTimeoutMs(next: number | null): void {
  statusTimeoutMs = next;
}

export function statusTimeoutText(ms: number): string {
  const amount =
    ms >= 1_000 ? `${String(Math.round(ms / 1_000))}s` : `${String(ms)}ms`;
  return `the engine did not answer the status check in ${amount}`;
}
export const WRITING_BEAT_MS = 20_000;
export const WRITING_MAX_MS = 15 * 60_000;

let writingBeatMs: number | null = null;

export function setAgentWritingBeatMs(next: number | null): void {
  writingBeatMs = next;
}

const CALLS_AFTER_LIMIT = 2;

const CANCEL_GRACE_MS = 200;
const KILL_AFTER_MS = 1_000;

export type AgentUsage = { readonly input: number; readonly output: number };

export type AgentTurn = {
  readonly stopReason: string;
  readonly text: string;
  readonly usage: AgentUsage | null;
  readonly limited: boolean;
};

export type AgentCommand = {
  readonly accountId: string;
  readonly command: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  readonly cwd: string;
  readonly idleMs: number;
  readonly signal?: AbortSignal;
};

export type AgentSession = AgentCommand & {
  readonly request: ModelRequest;
  readonly runTool?: (call: AgentToolCall) => Promise<AgentToolResult>;
  readonly onActivity: () => void;
  readonly onText?: (text: string) => void;
  readonly onTextTaken?: () => void;
  readonly onUsage?: (windows: readonly UsageWindow[]) => void;
};

type ToolHandler = (call: AgentToolCall) => Promise<AgentToolResult>;

type Entry = {
  accountId: string;
  commandKey: string;
  child: ChildProcess;
  peer: Peer;
  server: Server;
  dir: string;
  sessionId: string | null;
  pendingText: string;
  usage: AgentUsage | null;
  runTool: ToolHandler | undefined;
  onActivity: () => void;
  onText: (text: string) => void;
  onTextTaken: () => void;
  onUsage: ((windows: readonly UsageWindow[]) => void) | undefined;
  imagesInPrompt: boolean;
  writing: Set<string>;
  writingSince: number;
  writingBeat: ReturnType<typeof setInterval> | undefined;
  idleMs: number;
  idle: ReturnType<typeof setTimeout> | undefined;
  abortTimers: ReturnType<typeof setTimeout>[];
  generation: number;
  stopped: boolean;
  limited: boolean;
  callsAfterLimit: number;
  stopping: Promise<void> | undefined;
};

const entries = new Map<string, Entry>();
const gates = new Map<string, Promise<void>>();

export function enqueue<T>(
  accountId: string,
  body: () => Promise<T>,
): Promise<T> {
  const previous = gates.get(accountId) ?? Promise.resolve();
  const run = previous.then(body, body);
  const gate = run.then(
    () => undefined,
    () => undefined,
  );
  gates.set(accountId, gate);
  return run;
}

export async function closeAgentProcess(accountId: string): Promise<void> {
  const entry = entries.get(accountId);
  if (entry !== undefined) await stopEntry(entry);
}

export async function closeAgentProcesses(): Promise<void> {
  const pending = [...entries.values()].map((entry) => stopEntry(entry));
  await Promise.all(pending);
}

export function permissionChoice(
  title: string,
  options: readonly { readonly optionId: string; readonly kind: string }[],
):
  | { readonly outcome: "selected"; readonly optionId: string }
  | { readonly outcome: "cancelled" } {
  const allow = title.startsWith(CLAUDE_ENGINE.toolPrefix);
  const wanted = allow
    ? ["allow_once", "allow_always"]
    : ["reject_once", "reject_always"];
  const match = options.find((option) => wanted.includes(option.kind));
  if (match === undefined) return { outcome: "cancelled" };
  return { outcome: "selected", optionId: match.optionId };
}

export function listAgentModels(
  input: AgentCommand,
): Promise<readonly string[]> {
  return enqueue(input.accountId, async () => {
    const entry = await getEntry(input);
    try {
      const opened = await openSession(entry, input.cwd);
      return modelNames(opened.raw);
    } finally {
      await finish(entry, input.signal);
    }
  });
}

export function readAgentSignIn(input: AgentCommand): Promise<unknown> {
  const ms = statusTimeoutMs ?? STATUS_TIMEOUT_MS;
  const expired = new AbortController();
  const timer = setTimeout(() => {
    expired.abort();
  }, ms);
  const timedOut = (): AgentError =>
    new AgentError(statusTimeoutText(ms), null, "timeout");
  const isExpired = (): boolean => expired.signal.aborted;
  const progress = { began: false };
  const work = enqueue(input.accountId, async () => {
    if (isExpired()) throw timedOut();
    progress.began = true;
    try {
      return await askSignIn(input, expired.signal);
    } catch (error) {
      if (isExpired()) throw timedOut();
      throw error;
    }
  });
  const queued = new Promise<never>((_resolve, reject) => {
    expired.signal.addEventListener(
      "abort",
      () => {
        if (!progress.began) reject(timedOut());
      },
      { once: true },
    );
  });
  work.catch(() => undefined);
  queued.catch(() => undefined);
  return Promise.race([work, queued]).finally(() => {
    clearTimeout(timer);
  });
}

async function askSignIn(
  input: AgentCommand,
  expired: AbortSignal,
): Promise<unknown> {
  const entry = await getEntry(input, expired);
  const stop = (): void => {
    void stopEntry(entry);
  };
  expired.addEventListener("abort", stop, { once: true });
  try {
    return await entry.peer.request(CLAUDE_ENGINE.signInMethod, {});
  } finally {
    expired.removeEventListener("abort", stop);
    await finish(entry, expired.aborted ? expired : input.signal);
  }
}

export function runAgentSession(input: AgentSession): Promise<AgentTurn> {
  return enqueue(input.accountId, async () => {
    const entry = await getEntry(input);
    entry.idleMs = input.idleMs;
    entry.runTool = input.runTool;
    entry.onActivity = input.onActivity;
    entry.onText = input.onText ?? (() => undefined);
    entry.onTextTaken = input.onTextTaken ?? (() => undefined);
    entry.onUsage = input.onUsage;
    entry.limited = false;
    entry.callsAfterLimit = 0;
    entry.pendingText = "";
    entry.usage = null;
    const unlisten = watchAbort(entry, input.signal);
    const hitLimit = (): boolean => entry.limited;
    try {
      if (input.signal?.aborted === true)
        throw new AgentError("cancelled", null, "cancelled");
      const opened = await openSession(entry, input.cwd);
      await selectModel(entry, opened.raw, input.request.model);
      const result = await entry.peer.request("session/prompt", {
        sessionId: opened.sessionId,
        prompt: promptBlocks(input.request, entry.imagesInPrompt),
      });
      const stopReason = text(field(result, "stopReason")) ?? "end_turn";
      const usage = readUsage(field(result, "usage")) ?? entry.usage;
      const reply = entry.pendingText;
      entry.pendingText = "";
      entry.sessionId = null;
      return { stopReason, text: reply, usage, limited: hitLimit() };
    } catch (error) {
      if (hitLimit()) throw new AgentError(STEP_LIMIT_FAILURE, null, null);
      if (error instanceof RpcError)
        reportRateLimit(entry, field(error.data, "rateLimit"));
      throw toAgentError(error);
    } finally {
      unlisten();
      clearAbortTimers(entry);
      stopWriting(entry);
      entry.runTool = undefined;
      entry.onActivity = () => undefined;
      entry.onText = () => undefined;
      entry.onTextTaken = () => undefined;
      entry.onUsage = undefined;
      entry.sessionId = null;
      await finish(entry, input.signal);
    }
  });
}

async function getEntry(
  input: AgentCommand,
  starting?: AbortSignal,
): Promise<Entry> {
  const key = commandKey(input.command, input.env);
  const current = entries.get(input.accountId);
  if (
    current !== undefined &&
    current.commandKey === key &&
    alive(current) &&
    !current.stopped
  ) {
    clearIdle(current);
    current.idleMs = input.idleMs;
    return current;
  }
  if (current !== undefined) await stopEntry(current);
  return startEntry(
    input.accountId,
    input.command,
    input.env,
    input.idleMs,
    starting,
  );
}

async function startEntry(
  accountId: string,
  command: readonly string[],
  env: Readonly<Record<string, string>>,
  idleMs: number,
  starting?: AbortSignal,
): Promise<Entry> {
  const bin = command[0];
  if (bin === undefined)
    throw new AgentError("empty agent command", null, null);
  const launch = await agentLaunch(bin, childEnv(env));
  const dir = await mkdtemp(join(tmpdir(), "maru-agent-"));
  const child = spawn(launch.path, command.slice(1), {
    env: launch.env,
    stdio: ["pipe", "pipe", "ignore"],
    detached: true,
  });
  const stdin = child.stdin;
  const stdout = child.stdout;
  const holder: { entry: Entry | undefined } = { entry: undefined };
  const peer = new Peer(stdout, stdin, {
    notify: (method, params) => {
      const current = holder.entry;
      if (current !== undefined) onNotify(current, method, params);
    },
    request: (method, params) => answerPermission(method, params),
  });
  const server = createServer((socket) => {
    socket.on("error", () => {
      socket.destroy();
    });
    const mcp = new Peer(socket, socket, {
      request: (method, params) => {
        const current = holder.entry;
        if (current === undefined)
          return Promise.reject(new RpcError(-32603, "the agent is not ready"));
        return mcpRequest(current, method, params);
      },
    });
    socket.on("close", () => {
      mcp.fail(new Error("the mcp socket closed"));
    });
  });
  const entry: Entry = {
    accountId,
    commandKey: commandKey(command, env),
    child,
    peer,
    server,
    dir,
    sessionId: null,
    pendingText: "",
    usage: null,
    imagesInPrompt: false,
    runTool: undefined,
    onActivity: () => undefined,
    onText: () => undefined,
    onTextTaken: () => undefined,
    onUsage: undefined,
    writing: new Set(),
    writingSince: 0,
    writingBeat: undefined,
    idleMs,
    idle: undefined,
    abortTimers: [],
    generation: 1,
    stopped: false,
    limited: false,
    callsAfterLimit: 0,
    stopping: undefined,
  };
  holder.entry = entry;
  child.on("error", (error) => {
    peer.fail(error);
  });
  child.on("exit", () => {
    clearAbortTimers(entry);
    peer.fail(new Error("the agent exited"));
  });
  const abandon = (): void => {
    void stopEntry(entry);
  };
  starting?.addEventListener("abort", abandon, { once: true });
  try {
    if (starting?.aborted === true)
      throw new AgentError("the agent start was abandoned", null, null);
    await listen(entry);
    await chmod(socketPath(entry), SOCKET_MODE);
    const initialized = await peer.request("initialize", {
      protocolVersion: 1,
      clientCapabilities: {
        fs: { readTextFile: false, writeTextFile: false },
        terminal: false,
      },
      clientInfo: { name: "maru", version: "0.0.0" },
    });
    if (field(initialized, "protocolVersion") !== 1) {
      throw new AgentError("the agent protocol is not version 1", null, null);
    }
    entry.imagesInPrompt =
      field(initialized, "agentCapabilities", "promptCapabilities", "image") === true;
    if (entry.stopped)
      throw new AgentError("the agent start was abandoned", null, null);
    entries.set(accountId, entry);
    return entry;
  } catch (error) {
    await stopEntry(entry);
    throw toAgentError(error);
  } finally {
    starting?.removeEventListener("abort", abandon);
  }
}

function listen(entry: Entry): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (run: () => void): void => {
      if (settled) return;
      settled = true;
      run();
    };
    entry.server.once("error", (error) => {
      finish(() => {
        reject(error);
      });
    });
    entry.server.listen(socketPath(entry), () => {
      finish(() => {
        resolve();
      });
    });
  });
}

async function openSession(
  entry: Entry,
  cwd: string,
): Promise<{ readonly sessionId: string; readonly raw: unknown }> {
  clearIdle(entry);
  entry.pendingText = "";
  const result = await entry.peer.request("session/new", {
    cwd,
    mcpServers: [
      {
        name: CLAUDE_ENGINE.mcpServerName,
        command: process.execPath,
        args: [scriptPath("mcp-stdio")],
        env: [{ name: "MARU_MCP_SOCKET", value: socketPath(entry) }],
      },
    ],
    ...claudeSessionFields(),
  });
  const sessionId = text(field(result, "sessionId"));
  if (sessionId === undefined)
    throw new AgentError("session/new returned no session", null, null);
  entry.sessionId = sessionId;
  return { sessionId, raw: result };
}

async function selectModel(
  entry: Entry,
  raw: unknown,
  model: string,
): Promise<void> {
  if (model.length === 0 || entry.sessionId === null) return;
  const option = list(field(raw, "configOptions")).find(
    (item) => text(field(item, "category")) === "model",
  );
  const configId = text(field(option, "id"));
  if (configId === undefined) return;
  try {
    await entry.peer.request("session/set_config_option", {
      sessionId: entry.sessionId,
      configId,
      value: model,
    });
  } catch (error) {
    if (error instanceof RpcError && error.code === -32601) return;
    throw error;
  }
}

function onNotify(entry: Entry, method: string, params: unknown): void {
  if (method !== "session/update") return;
  const sessionId = text(field(params, "sessionId"));
  if (sessionId === undefined || sessionId !== entry.sessionId) return;
  const update = field(params, "update");
  const kind = text(field(update, "sessionUpdate"));
  entry.onActivity();
  if (kind === "agent_message_chunk") {
    const content = field(update, "content");
    const piece = text(field(content, "type")) === "text" ? (text(field(content, "text")) ?? "") : "";
    if (piece.length > 0) {
      entry.pendingText += piece;
      entry.onText(piece);
    }
    return;
  }
  if (kind === "usage_update") {
    const usage = readUsage(update);
    if (usage !== null) entry.usage = usage;
    reportRateLimit(entry, field(update, "_meta", CLAUDE_RATE_LIMIT_META));
    return;
  }
  if (kind === "tool_call" || kind === "tool_call_update")
    noteToolCall(entry, kind, update);
}

function noteToolCall(entry: Entry, kind: string, update: unknown): void {
  const id = text(field(update, "toolCallId"));
  if (id === undefined) return;
  const status = text(field(update, "status"));
  if (status === "completed" || status === "failed") {
    entry.writing.delete(id);
    if (entry.writing.size === 0) stopWriting(entry);
    return;
  }
  if (kind === "tool_call") startWriting(entry, id);
}

function startWriting(entry: Entry, id: string): void {
  entry.writing.add(id);
  if (entry.writingBeat !== undefined) return;
  entry.writingSince = Date.now();
  const beat = setInterval(() => {
    if (Date.now() - entry.writingSince > WRITING_MAX_MS) {
      stopWriting(entry);
      return;
    }
    entry.onActivity();
  }, writingBeatMs ?? WRITING_BEAT_MS);
  beat.unref();
  entry.writingBeat = beat;
}

function stopWriting(entry: Entry): void {
  entry.writing.clear();
  if (entry.writingBeat === undefined) return;
  clearInterval(entry.writingBeat);
  entry.writingBeat = undefined;
}

function reportRateLimit(entry: Entry, info: unknown): void {
  if (info === undefined || entry.onUsage === undefined) return;
  const windows = claudeUsageFromRateLimit(info, new Date());
  if (windows.length > 0) entry.onUsage(windows);
}

function answerPermission(method: string, params: unknown): Promise<unknown> {
  if (method !== "session/request_permission") {
    return Promise.reject(new RpcError(-32601, `no handler for ${method}`));
  }
  const title = text(field(params, "toolCall", "title")) ?? "";
  const options = list(field(params, "options")).flatMap((option) => {
    const optionId = text(field(option, "optionId"));
    const kind = text(field(option, "kind"));
    if (optionId === undefined || kind === undefined) return [];
    return [{ optionId, kind }];
  });
  const choice = permissionChoice(title, options);
  if (choice.outcome === "cancelled")
    return Promise.resolve({ outcome: { outcome: "cancelled" } });
  return Promise.resolve({
    outcome: { outcome: "selected", optionId: choice.optionId },
  });
}

function mcpRequest(
  entry: Entry,
  method: string,
  params: unknown,
): Promise<unknown> {
  if (method === "initialize") {
    const version = text(field(params, "protocolVersion")) ?? "2025-06-18";
    return Promise.resolve({
      protocolVersion: version,
      capabilities: { tools: {} },
      serverInfo: { name: "maru", version: "0.0.0" },
    });
  }
  if (method === "tools/list") {
    return Promise.resolve({
      tools: MODEL_TOOLS.map((tool) => ({
        name: tool.name,
        description: tool.description,
        inputSchema: tool.parameters,
      })),
    });
  }
  if (method === "ping") return Promise.resolve({});
  if (method === "tools/call") return callTool(entry, params);
  return Promise.reject(new RpcError(-32601, `no handler for ${method}`));
}

async function callTool(entry: Entry, params: unknown): Promise<unknown> {
  const name = text(field(params, "name")) ?? "";
  const narration = entry.pendingText;
  entry.pendingText = "";
  if (narration.length > 0) entry.onTextTaken();
  if (entry.limited) {
    entry.callsAfterLimit += 1;
    if (entry.callsAfterLimit <= CALLS_AFTER_LIMIT) return toolContent(STEP_LIMIT_NOTE, true);
    cancelSession(entry);
    scheduleKill(entry);
    return toolContent(STEP_LIMIT_NOTE, true);
  }
  stopWriting(entry);
  entry.onActivity();
  const run = entry.runTool;
  if (run === undefined) return toolContent("tools are not available", true);
  try {
    const result = await run({
      name,
      arguments: field(params, "arguments") ?? {},
      callId: text(field(params, "callId")) ?? "",
      narration,
    });
    if (result.isError && result.text === STEP_LIMIT_NOTE) entry.limited = true;
    return toolContent(result.text, result.isError, result.content);
  } catch (error) {
    const message =
      error instanceof Error && error.message.length > 0
        ? error.message
        : "the tool failed";
    return toolContent(message, true);
  }
}

function toolContent(
  body: string,
  isError: boolean,
  extra: readonly ContentBlock[] = [],
): {
  readonly content: readonly ContentBlock[];
  readonly isError: boolean;
} {
  return { content: [{ type: "text", text: body }, ...extra], isError };
}

function watchAbort(entry: Entry, signal: AbortSignal | undefined): () => void {
  if (signal === undefined) return () => undefined;
  const onAbort = (): void => {
    cancelSession(entry);
    scheduleKill(entry);
  };
  if (signal.aborted) {
    onAbort();
    return () => undefined;
  }
  signal.addEventListener("abort", onAbort);
  return () => {
    signal.removeEventListener("abort", onAbort);
  };
}

function scheduleKill(entry: Entry): void {
  if (entry.abortTimers.length > 0) return;
  const generation = entry.generation;
  const term = setTimeout(() => {
    if (entry.generation === generation && alive(entry))
      entry.child.kill("SIGTERM");
  }, CANCEL_GRACE_MS);
  const kill = setTimeout(() => {
    if (entry.generation === generation && alive(entry))
      entry.child.kill("SIGKILL");
  }, CANCEL_GRACE_MS + KILL_AFTER_MS);
  entry.abortTimers.push(term, kill);
}

function cancelSession(entry: Entry): void {
  const sessionId = entry.sessionId;
  if (sessionId === null) return;
  entry.peer.notify("session/cancel", { sessionId });
}

async function finish(
  entry: Entry,
  signal: AbortSignal | undefined,
): Promise<void> {
  if (signal?.aborted === true || entry.stopped || !alive(entry)) {
    await stopEntry(entry);
    return;
  }
  armIdle(entry);
}

function armIdle(entry: Entry): void {
  clearIdle(entry);
  const generation = entry.generation;
  const timer = setTimeout(() => {
    if (entry.generation !== generation || entry.stopped) return;
    void stopEntry(entry);
  }, entry.idleMs);
  timer.unref();
  entry.idle = timer;
}

function clearIdle(entry: Entry): void {
  if (entry.idle === undefined) return;
  clearTimeout(entry.idle);
  entry.idle = undefined;
}

function clearAbortTimers(entry: Entry): void {
  for (const timer of entry.abortTimers) clearTimeout(timer);
  entry.abortTimers = [];
}

async function stopEntry(entry: Entry): Promise<void> {
  if (entry.stopping !== undefined) return entry.stopping;
  entry.stopped = true;
  entry.generation += 1;
  clearIdle(entry);
  if (entries.get(entry.accountId) === entry) entries.delete(entry.accountId);
  entry.stopping = killAndRemove(entry);
  await entry.stopping;
}

async function killAndRemove(entry: Entry): Promise<void> {
  await killChild(entry.child);
  clearAbortTimers(entry);
  entry.peer.fail(new Error("the agent stopped"));
  await new Promise<void>((resolve) => {
    entry.server.close(() => {
      resolve();
    });
  });
  await rm(entry.dir, { recursive: true, force: true });
}

function killChild(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null)
    return Promise.resolve();
  return new Promise((resolve) => {
    const kill = setTimeout(() => {
      if (child.exitCode === null && child.signalCode === null)
        signalGroup(child, "SIGKILL");
    }, KILL_AFTER_MS);
    child.once("exit", () => {
      clearTimeout(kill);
      signalGroup(child, "SIGKILL");
      resolve();
    });
    signalGroup(child, "SIGTERM");
  });
}

function signalGroup(child: ChildProcess, signal: NodeJS.Signals): void {
  const pid = child.pid;
  try {
    if (pid !== undefined) {
      process.kill(-pid, signal);
      return;
    }
  } catch {
    if (child.exitCode !== null || child.signalCode !== null) return;
  }
  child.kill(signal);
}

function alive(entry: Entry): boolean {
  return entry.child.exitCode === null && entry.child.signalCode === null;
}

async function agentLaunch(
  bin: string,
  env: NodeJS.ProcessEnv,
): Promise<{ readonly path: string; readonly env: NodeJS.ProcessEnv }> {
  const adapter = await resolveEngine({ label: bin, bin }, env);
  if (!adapter.found)
    throw new AgentError(
      notInstalledText({ label: bin }, adapter.checked),
      null,
      null,
    );
  const cli = await resolveEngine(ENGINES.claude, env);
  const withCli = cli.found ? withBinDir(env, cli.path) : env;
  return { path: adapter.path, env: withBinDir(withCli, adapter.path) };
}

function commandKey(
  command: readonly string[],
  env: Readonly<Record<string, string>>,
): string {
  return `${command.join("\0")}\0${JSON.stringify(env)}`;
}

function childEnv(extra: Readonly<Record<string, string>>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === "string") env[key] = value;
  }
  for (const [key, value] of Object.entries(extra)) env[key] = value;
  return env;
}

function socketPath(entry: Entry): string {
  return join(entry.dir, "mcp.sock");
}

function scriptPath(name: string): string {
  const here = fileURLToPath(import.meta.url);
  const ext = here.endsWith(".ts") ? ".ts" : ".js";
  return join(dirname(here), `${name}${ext}`);
}

function modelNames(raw: unknown): string[] {
  const names: string[] = [];
  for (const option of list(field(raw, "configOptions"))) {
    if (text(field(option, "category")) !== "model") continue;
    for (const choice of list(field(option, "options"))) {
      const value = text(field(choice, "value"));
      if (value !== undefined && value.length > 0 && value.length <= 200)
        names.push(value);
    }
  }
  return names;
}

function readUsage(value: unknown): AgentUsage | null {
  const input = field(value, "inputTokens") ?? field(value, "input");
  const output = field(value, "outputTokens") ?? field(value, "output");
  if (typeof input !== "number" || typeof output !== "number") return null;
  return { input, output };
}

function toAgentError(error: unknown): Error {
  if (error instanceof AgentError) return error;
  if (error instanceof RpcError)
    return new AgentError(error.message, error.code, null);
  if (error instanceof Error) return error;
  return new AgentError("the agent request failed", null, null);
}
