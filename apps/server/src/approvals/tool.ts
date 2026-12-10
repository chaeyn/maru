import { writeAudit } from "./audit.js";
import { buildDraftPreview } from "./draft.js";
import { APPROVAL_EXPIRED } from "./constants.js";
import { requestApproval } from "./store.js";
import { assessInstalled, type ToolAssessment } from "../tools/run.js";
import type { LoopHost, StoredToolCall, ToolOutcome } from "../loop/engine.js";
import { Cancelled } from "../providers/index.js";

type RuledAssessment = Extract<ToolAssessment, { kind: "ruled" }>;

export async function approveToolCall(
  host: LoopHost,
  call: StoredToolCall,
  execute: (call: StoredToolCall) => Promise<ToolOutcome>,
): Promise<ToolOutcome> {
  const assessed = await assessInstalled(call);
  if (assessed === null) return execute(call);
  if (assessed.kind === "stored") return execute(call);
  const recheck = async (): Promise<boolean> => {
    const again = await assessInstalled(call);
    return again !== null && again.kind !== "stored" && again.decision === "allow";
  };
  return approveRuled(host, call, assessed, recheck, execute);
}

export async function approveRuled(
  host: LoopHost,
  call: StoredToolCall,
  assessed: RuledAssessment,
  recheck: () => Promise<boolean>,
  execute: (call: StoredToolCall) => Promise<ToolOutcome>,
): Promise<ToolOutcome> {
  const now = host.now().toISOString();
  const actor = `bot:${call.botId}`;
  if (assessed.decision === "allow") {
    writeAudit(host.db, now, actor, "tool.allow", assessed.tool);
    return execute(call);
  }
  if (assessed.decision === "deny") {
    writeAudit(host.db, now, actor, "tool.deny", assessed.tool);
    return denied("This call is not allowed.");
  }
  const common = {
    db: host.db,
    hub: host.hub,
    now,
    botId: call.botId,
    conversationId: call.conversationId,
    turnId: call.turnId,
    tool: assessed.tool,
    summary: assessed.summary,
    detail: assessed.detail,
    actor,
    signal: call.signal,
    ...(assessed.binding === undefined ? {} : { binding: assessed.binding }),
  };
  const answer =
    assessed.draft === undefined
      ? await requestApproval({ ...common, recheck })
      : await requestApproval({ ...common, kind: "draft", preview: buildDraftPreview(assessed.draft) });
  if (call.signal.aborted) throw new Cancelled();
  if (answer === "allow") return execute({ ...call, granted: true });
  if (answer === "expire") return denied(APPROVAL_EXPIRED);
  return denied("This call is not allowed.");
}

function denied(text: string): ToolOutcome {
  return { status: "denied", summary: "Not allowed", text };
}
