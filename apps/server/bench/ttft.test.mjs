import { describe, expect, it } from "vitest";
import { firstTokens, renderTable, summarize } from "./ttft.mjs";

const LOG = [
  JSON.stringify({ ts: "2026-12-11T00:00:00.100Z", level: "info", event: "first token", conversation: "conv-a", account: "bench-sdk", engine: "claude sdk", ms: 610 }),
  JSON.stringify({ ts: "2026-12-11T00:00:00.200Z", level: "info", event: "claude process start", conversation: "conv-a", reason: "first turn" }),
  JSON.stringify({ ts: "2026-12-11T00:00:01.300Z", level: "info", event: "first token", conversation: "conv-b", account: "bench-chat", engine: "openai-compatible chat-completions", ms: 4 }),
  JSON.stringify({ ts: "2026-12-11T00:00:02.000Z", level: "info", event: "first token", conversation: "conv-a", account: "bench-sdk", engine: "claude sdk", ms: 590 }),
].join("\n");

describe("time to first token bench", () => {
  it("reads the first-token lines of one conversation from the daemon log", () => {
    expect(firstTokens(LOG, "conv-a")).toEqual([
      { at: Date.parse("2026-12-11T00:00:00.100Z"), ms: 610, engine: "claude sdk" },
      { at: Date.parse("2026-12-11T00:00:02.000Z"), ms: 590, engine: "claude sdk" },
    ]);
  });

  it("keeps the first turn apart and takes the median of the later turns", () => {
    const summary = summarize([
      { engine: "claude", sendMs: 900, callMs: 850 },
      { engine: "claude", sendMs: 30, callMs: 20 },
      { engine: "claude", sendMs: 50, callMs: 40 },
      { engine: "claude", sendMs: 40, callMs: 30 },
    ]);
    expect(summary).toEqual({ engine: "claude", firstSendMs: 900, firstCallMs: 850, laterSendMs: 40, laterCallMs: 30 });
    expect(renderTable([{ label: "Claude subscription", ...summary }])).toContain("| Claude subscription | `claude` | 900 ms | 850 ms | 40 ms | 30 ms |");
  });
});
