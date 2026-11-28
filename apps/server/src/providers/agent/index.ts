import { chmod, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import type { ModelInfo } from "@chaeyn/maru-protocol";
import { CLAUDE_ADAPTER_PACKAGE, CLAUDE_ADAPTER_VERSION, CLAUDE_ENGINE, CLAUDE_IDLE_MS, readClaudeSignIn } from "../../engines/index.js";
import { DIRECTORY_MODE } from "../../daemon/paths.js";
import { decorateModel } from "../../models/catalog.js";
import {
  Cancelled,
  type AgentAccount,
  type ModelCatalog,
  type ModelEvent,
  type ModelRequest,
  type Provider,
  type ProviderAccount,
  type ProviderCallOptions,
  type Stop,
} from "../types.js";
import { classifyAgent } from "./classify.js";
import { AgentError, STEP_LIMIT_FAILURE } from "./error.js";
import { listAgentModels, readAgentSignIn, runAgentSession, type AgentSession } from "./pool.js";

export { classifyAgent };
export { closeAgentProcess, closeAgentProcesses, permissionChoice } from "./pool.js";

export type AgentProviderOptions = {
  readonly command?: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
  readonly idleMs?: number;
};

type AgentRuntime = {
  readonly command: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  readonly idleMs: number;
};

let runtimeOverride: AgentProviderOptions | null = null;

export function setAgentRuntime(next: AgentProviderOptions | null): void {
  runtimeOverride = next;
}

export function createAgentProvider(options: AgentProviderOptions = {}): Provider {
  return {
    wire: "agent",
    classify: classifyAgent,
    models(account: ProviderAccount): Promise<ModelCatalog> {
      const agent = requireAgent(account);
      const runtime = resolveRuntime(options);
      return listAgentModels({ accountId: agent.id, command: runtime.command, env: runtime.env, cwd: tmpdir(), idleMs: runtime.idleMs }).then((names) => ({
        models: names.map((id) => modelInfo(id)),
        builtIn: false,
      }));
    },
    stream(request: ModelRequest, account: ProviderAccount, callOptions?: ProviderCallOptions): AsyncIterable<ModelEvent> {
      return streamAgent(request, requireAgent(account), callOptions, resolveRuntime(options));
    },
  };
}

export function subscriptionSignIn(accountId: string): Promise<boolean> {
  const runtime = resolveRuntime({});
  return readAgentSignIn({
    accountId,
    command: runtime.command,
    env: runtime.env,
    cwd: tmpdir(),
    idleMs: runtime.idleMs,
  }).then((raw) => readClaudeSignIn(raw).signedIn);
}

function resolveRuntime(options: AgentProviderOptions): AgentRuntime {
  const picked = options.command !== undefined ? options : runtimeOverride ?? {};
  return {
    command: picked.command ?? ["npx", "--yes", `${CLAUDE_ADAPTER_PACKAGE}@${CLAUDE_ADAPTER_VERSION}`],
    env: { ...CLAUDE_ENGINE.env, ...picked.env },
    idleMs: picked.idleMs ?? CLAUDE_IDLE_MS,
  };
}

export const agentProvider = createAgentProvider();

function requireAgent(account: ProviderAccount): AgentAccount {
  if (account.wire !== "agent") throw new AgentError("this account is not on the agent wire", null, null);
  return account;
}

function modelInfo(id: string): ModelInfo {
  return decorateModel({ id, label: id, efforts: [], contextWindow: null });
}

async function* streamAgent(
  request: ModelRequest,
  account: AgentAccount,
  callOptions: ProviderCallOptions | undefined,
  provider: { readonly command: readonly string[]; readonly env: Readonly<Record<string, string>>; readonly idleMs: number },
): AsyncGenerator<ModelEvent> {
  const cwd = callOptions?.cwd ?? tmpdir();
  if (callOptions?.cwd !== undefined) {
    await mkdir(callOptions.cwd, { recursive: true, mode: DIRECTORY_MODE });
    await chmod(callOptions.cwd, DIRECTORY_MODE);
  }
  const queue: ModelEvent[] = [];
  let wake: (() => void) | undefined;
  let failure: unknown;
  let finished = false;
  const ended = (): boolean => finished;
  const signal = request.signal;
  const poke = (): void => {
    const resolve = wake;
    wake = undefined;
    if (resolve !== undefined) resolve();
  };
  const task = runAgentSession({
    accountId: account.id,
    command: provider.command,
    env: provider.env,
    cwd,
    idleMs: provider.idleMs,
    request,
    ...(signal === undefined ? {} : { signal }),
    ...(callOptions?.runTool === undefined ? {} : { runTool: callOptions.runTool }),
    ...(callOptions?.onUsage === undefined ? {} : { onUsage: callOptions.onUsage }),
    onActivity: () => {
      queue.push({ type: "usage", input: 0, output: 0 });
      poke();
    },
    onText: (piece) => {
      queue.push({ type: "text", text: piece });
      poke();
    },
    onTextTaken: () => {
      queue.push({ type: "text_taken" });
      poke();
    },
  } satisfies AgentSession).then(
    (result) => {
      if (signal?.aborted === true) {
        finished = true;
        poke();
        return;
      }
      if (result.limited && (result.stopReason === "cancelled" || result.stopReason === "canceled")) {
        failure = new AgentError(STEP_LIMIT_FAILURE, null, null);
        finished = true;
        poke();
        return;
      }
      if (result.stopReason === "cancelled" || result.stopReason === "canceled") {
        failure = new Cancelled();
        finished = true;
        poke();
        return;
      }
      if (result.usage !== null) queue.push({ type: "usage", input: result.usage.input, output: result.usage.output });
      queue.push({
        type: "done",
        stop: stopOf(result.stopReason),
        rawStop: result.stopReason,
        refusal: result.stopReason === "refusal" ? result.text : "",
        output: [],
        error: undefined,
      });
      finished = true;
      poke();
    },
    (error: unknown) => {
      failure = error;
      finished = true;
      poke();
    },
  );
  try {
    for (;;) {
      if (queue.length === 0) {
        if (ended()) break;
        await new Promise<void>((resolve) => {
          wake = resolve;
        });
        continue;
      }
      const event = queue.shift();
      if (event !== undefined) yield event;
    }
  } finally {
    await task;
  }
  if (signal?.aborted === true) return;
  if (failure instanceof Error) throw failure;
  if (failure !== undefined) throw new AgentError("the agent request failed", null, null);
}

function stopOf(reason: string): Stop {
  if (reason === "end_turn" || reason === "end" || reason === "stop") return "end";
  if (reason === "refusal") return "refusal";
  if (reason === "max_tokens" || reason === "max_output_tokens") return "max_tokens";
  return "end";
}
