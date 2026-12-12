import type { DatabaseSync } from "node:sqlite";
import { appendEvent } from "../db/database.js";
import { json, text } from "../db/rows.js";

function connectorAllowKey(connectorId: string, tool: string): string {
  return `connector:${connectorId.trim()}/${tool.trim()}`;
}

export function dropConnectorAllowlist(
  db: DatabaseSync,
  connectorId: string,
  tools: readonly string[],
  now: string,
): void {
  if (tools.length === 0) return;
  const keys = new Set(tools.map((tool) => connectorAllowKey(connectorId, tool)));
  const rows = db.prepare("SELECT id, allowlist FROM bots").all();
  for (const row of rows) {
    const current = json(row, "allowlist");
    if (!Array.isArray(current)) continue;
    const next = current.filter((entry) => typeof entry !== "string" || !keys.has(entry.trim()));
    if (next.length === current.length) continue;
    const id = text(row, "id");
    db.prepare("UPDATE bots SET allowlist = ? WHERE id = ?").run(JSON.stringify(next), id);
    appendEvent(db, { type: "bot", ref: id, createdAt: now });
  }
}
