import type { DatabaseSync } from "node:sqlite";
import { text, textOrNull } from "../db/rows.js";
import { shownFacts } from "../loop/context.js";
import { sessionSources } from "../loop/facts-snapshot.js";
import { recallNote } from "./recall.js";

export interface RecallTurn {
  readonly id: string;
  readonly conversationId: string;
  readonly botId: string;
}

const NEWEST_USER_ROW = "SELECT id, text, data FROM messages WHERE turn_id = ? AND kind = 'user' ORDER BY seq DESC LIMIT 1";

export function attachRecall(db: DatabaseSync, dataDir: string | undefined, turn: RecallTurn): void {
  try {
    const row = db.prepare(NEWEST_USER_ROW).get(turn.id);
    if (row === undefined) return;
    const data = JSON.parse(textOrNull(row, "data") ?? "{}") as Record<string, unknown>;
    if (typeof data["recall"] === "string") return;
    const route = data["route"];
    const hidden = typeof route === "object" && route !== null && (route as Record<string, unknown>)["hidden"] === true;
    const shown = dataDir === undefined ? "" : shownFacts(sessionSources(db, dataDir, turn.botId, turn.conversationId));
    const note = hidden
      ? ""
      : recallNote({ db, dataDir, botId: turn.botId, conversationId: turn.conversationId }, textOrNull(row, "text") ?? "", shown);
    db.prepare("UPDATE messages SET data = json_set(data, '$.recall', ?) WHERE id = ?").run(note, text(row, "id"));
  } catch {
    return;
  }
}
