import { createConnection } from "node:net";
import { createInterface } from "node:readline";
import { describe, expect, it } from "vitest";
import { FakeSdk, apiError, assistantText, init, success, tick, type FakeQuery } from "../../engines/claude-sdk-fake.test-util.js";
import { agentProvider } from "./index.js";
import { streamSdk, type SdkTurnAccount } from "./sdk.js";
import { Cancelled, type ModelEvent, type ModelRequest } from "../types.js";
import { AgentError } from "./error.js";

const KEY = "sk-ant-api03-MAINKEY-0123456789abcdef";
const ACCOUNT: SdkTurnAccount = { id: "anthropic-key", provider: "claude", wire: "agent", sdk: { apiKey: KEY } };
const REQUEST: ModelRequest = { model: "claude-sonnet-test", system: "You are Maru.", messages: [{ role: "user", text: "hello" }] };

async function collect(stream: AsyncIterable<ModelEvent>): Promise<ModelEvent[]> {
  const events: ModelEvent[] = [];
  for await (const event of stream) events.push(event);
  return events;
}

async function rpc(socket: string, calls: readonly { method: string; params: unknown }[]): Promise<unknown[]> {
  const connection = createConnection(socket);
  await new Promise<void>((resolve) => {
    connection.once("connect", () => {
      resolve();
    });
  });
  const lines = createInterface({ input: connection });
  const replies: unknown[] = [];
  const iterator = lines[Symbol.asyncIterator]();
  for (const [index, call] of calls.entries()) {
    connection.write(`${JSON.stringify({ jsonrpc: "2.0", id: index + 1, method: call.method, params: call.params })}\n`);
    const next = await iterator.next();
    replies.push((JSON.parse(String(next.value)) as { result: unknown }).result);
  }
  connection.end();
  return replies;
}

function socketOf(query: FakeQuery): string {
  const server = query.options.mcpServers?.["maru"];
  const socket = server?.env["MARU_MCP_SOCKET"];
  if (socket === undefined) throw new Error("no mcp socket");
  return socket;
}

describe("the API-key main model on the Agent SDK", () => {
  it("streams the answer, usage, and a done event", async () => {
    const sdk = new FakeSdk();
    sdk.onQuery = (query) => {
      query.push(init(), assistantText("Hi there"), success("Hi there"));
    };
    const events = await collect(streamSdk(REQUEST, ACCOUNT, { cwd: "/tmp" }, { sdk, env: { PATH: "/bin" } }));
    expect(events.map((event) => event.type)).toEqual(["text", "usage", "done"]);
    expect(events[0]).toEqual({ type: "text", text: "Hi there" });
    expect(events[1]).toEqual({ type: "usage", input: 13, output: 5, cacheRead: 2, cacheWrite: 1, costUsd: 0.01 });
    expect(events[2]).toMatchObject({ type: "done", stop: "end" });
    expect(sdk.last.inputs).toEqual(["hello"]);
  });

  it("sends an attached image to the model as a picture", async () => {
    const sdk = new FakeSdk();
    sdk.onQuery = (query) => {
      query.push(success("seen"));
    };
    const request: ModelRequest = {
      ...REQUEST,
      messages: [{ role: "user", text: "what is this", images: [{ mediaType: "image/png", data: "aGVsbG8=", name: "a.png" }] }],
    };
    await collect(streamSdk(request, ACCOUNT, { cwd: "/tmp" }, { sdk, env: {} }));
    const sent = JSON.parse(sdk.last.inputs[0] ?? "[]") as { type: string; source?: { media_type: string; data: string } }[];
    const image = sent.find((block) => block.type === "image");
    expect(image?.source).toEqual({ type: "base64", media_type: "image/png", data: "aGVsbG8=" });
    expect(sdk.last.closed).toBe(true);
  });

  it("reports the cost of the turn on its usage event", async () => {
    const sdk = new FakeSdk();
    sdk.onQuery = (query) => {
      query.push(success("ok", {}, 0.25));
    };
    const events = await collect(streamSdk(REQUEST, ACCOUNT, { cwd: "/tmp" }, { sdk, env: {} }));
    expect(events.filter((event) => event.type === "usage")).toEqual([
      { type: "usage", input: 13, output: 5, cacheRead: 2, cacheWrite: 1, costUsd: 0.25 },
    ]);
  });

  it("runs tools, system prompt, and the key the way the contract says", async () => {
    const sdk = new FakeSdk();
    sdk.onQuery = (query) => {
      query.push(success());
    };
    await collect(streamSdk(REQUEST, ACCOUNT, { cwd: "/tmp" }, { sdk, env: { PATH: "/bin", CLAUDE_CODE_OAUTH_TOKEN: "subscription" } }));
    const options = sdk.last.options;
    expect(options.env["ANTHROPIC_API_KEY"]).toBe(KEY);
    expect(options.env["CLAUDE_CODE_OAUTH_TOKEN"]).toBeUndefined();
    expect(options.tools).toEqual([]);
    expect(options.allowedTools).toEqual(["mcp__maru"]);
    expect(options.settingSources).toEqual([]);
    expect(options.strictMcpConfig).toBe(true);
    expect(options.persistSession).toBe(false);
    expect(options.systemPrompt).toBe("You are Maru.");
    expect(options.model).toBe("claude-sonnet-test");
    const { env, ...rest } = options;
    void env;
    expect(JSON.stringify(rest)).not.toContain(KEY);
  });

  it("bridges Maru tools over MCP and hands the narration to the tool call", async () => {
    const sdk = new FakeSdk();
    const seen: unknown[] = [];
    sdk.onQuery = (query) => {
      query.push(assistantText("Let me look."));
      void (async () => {
        await tick();
        const replies = await rpc(socketOf(query), [
          { method: "initialize", params: { protocolVersion: "2025-06-18" } },
          { method: "tools/list", params: {} },
          { method: "tools/call", params: { name: "read", arguments: { path: "notes.md" } } },
        ]);
        seen.push(replies);
        query.push(success("done"));
      })();
    };
    const events = await collect(
      streamSdk(REQUEST, ACCOUNT, {
        cwd: "/tmp",
        runTool: (call) => {
          seen.push(call);
          return Promise.resolve({ text: "file body", isError: false });
        },
      }, { sdk, env: {} }),
    );
    expect(events.map((event) => event.type)).toContain("text_taken");
    expect(seen[0]).toMatchObject({ name: "read", arguments: { path: "notes.md" }, narration: "Let me look." });
    const replies = seen[1] as { tools?: { name: string }[]; content?: { text: string }[] }[];
    expect(replies[1]?.tools?.map((tool) => tool.name)).toEqual(expect.arrayContaining(["read", "web_search"]));
    expect(replies[2]).toMatchObject({ content: [{ type: "text", text: "file body" }], isError: false });
  });

  it("fails an API error with its HTTP status and classifies a rejected key as auth", async () => {
    const sdk = new FakeSdk();
    sdk.onQuery = (query) => {
      query.push(apiError(`API Error: 401 invalid x-api-key ${KEY}`, 401));
    };
    const error = await collect(streamSdk(REQUEST, ACCOUNT, { cwd: "/tmp" }, { sdk, env: {} })).then(
      () => null,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(AgentError);
    expect((error as Error).message).not.toContain(KEY);
    expect(agentProvider.classify(error)).toMatchObject({ failure: "auth", action: "skip", skip: "until-fixed" });
  });

  it.each([
    [429, "rate_limit", "retry"],
    [529, "overload", "retry"],
    [404, "model_not_found", "skip"],
  ])("classifies HTTP %i as %s", async (status, failure, action) => {
    const sdk = new FakeSdk();
    sdk.onQuery = (query) => {
      query.push(apiError(`API Error: ${String(status)} problem`, status));
    };
    const error = await collect(streamSdk(REQUEST, ACCOUNT, { cwd: "/tmp" }, { sdk, env: {} })).catch((caught: unknown) => caught);
    expect(agentProvider.classify(error)).toMatchObject({ failure, action });
  });

  it("stops quietly when the turn is cancelled", async () => {
    const sdk = new FakeSdk();
    const controller = new AbortController();
    sdk.onQuery = (query) => {
      query.push(assistantText("working"));
    };
    const stream = streamSdk({ ...REQUEST, signal: controller.signal }, ACCOUNT, { cwd: "/tmp" }, { sdk, env: {} });
    const done = collect(stream);
    await tick();
    controller.abort();
    await expect(done).resolves.toBeDefined();
    expect(sdk.last.interrupts).toBeGreaterThan(0);
  });

  it("reports an interrupt the user did not ask for as a cancelled turn", async () => {
    const sdk = new FakeSdk();
    sdk.onQuery = (query) => {
      void query.interrupt();
    };
    const error = await collect(streamSdk(REQUEST, ACCOUNT, { cwd: "/tmp" }, { sdk, env: {} })).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(Cancelled);
  });
});
