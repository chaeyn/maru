import { redactDeviceText } from "../devices/redact.js";
import type { AsideTool } from "./mac-aside.js";
import { browserUrl } from "./mac-plan.js";
import { mcpText, type MacReply } from "./mac-reply.js";

export const TASK_NOT_READY = "Aside MCP has no tool that takes a task.";
const TASK_MAX = 8000;
const RESULT_MAX = 20_000;
const TASK_TOOLS = ["exec", "task", "run_task"] as const;
const PROMPT_FIELDS = ["prompt", "task", "input", "message", "query"] as const;

type TaskPlan = { readonly kind: "run"; readonly prompt: string } | { readonly kind: "refuse"; readonly text: string };

export function planTask(args: Record<string, unknown>): TaskPlan {
  const task = typeof args["task"] === "string" ? args["task"].trim() : "";
  if (task.length === 0) return { kind: "refuse", text: "desktop_task needs a task." };
  if (task.length > TASK_MAX) return { kind: "refuse", text: "That task is too long." };
  const raw = typeof args["url"] === "string" ? args["url"].trim() : "";
  if (raw.length === 0) return { kind: "run", prompt: task };
  const url = browserUrl(raw);
  if (url === null) return { kind: "refuse", text: "A browser task needs an http or https url." };
  return { kind: "run", prompt: `${task}\n\nStart at ${url}` };
}

export function chooseTaskTool(tools: readonly AsideTool[]): { readonly name: string; readonly field: string } | null {
  for (const name of TASK_TOOLS) {
    const tool = tools.find((entry) => entry.name === name);
    if (tool !== undefined) return { name, field: promptField(tool.inputSchema) };
  }
  return null;
}

export function taskResult(result: unknown): MacReply {
  const failed = objectOf(result)?.["isError"] === true;
  const text = redactDeviceText(mcpText(result)).slice(0, RESULT_MAX);
  if (failed) return { ok: false, text: text.length > 0 ? text : "Aside did not finish the task." };
  return { ok: true, text: text.length > 0 ? text : "Aside finished the task and reported nothing." };
}

function promptField(schema: unknown): string {
  const properties = objectOf(objectOf(schema)?.["properties"]);
  if (properties === null) return "prompt";
  for (const name of PROMPT_FIELDS) {
    if (isStringSchema(properties[name])) return name;
  }
  const required = objectOf(schema)?.["required"];
  const names: unknown[] = Array.isArray(required) ? required : [];
  for (const name of names) {
    if (typeof name === "string" && isStringSchema(properties[name])) return name;
  }
  return "prompt";
}

function isStringSchema(value: unknown): boolean {
  return objectOf(value)?.["type"] === "string";
}

function objectOf(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}
