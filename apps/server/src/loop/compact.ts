import type { DatabaseSync } from "node:sqlite";
import { historyTokens, parse } from "@chaeyn/maru-protocol";
import { providerAccountFor } from "../accounts/accounts.js";
import { listStoredMessages, type StoredMessage } from "../conversations/messages.js";
import { recordTurnUsage } from "../conversations/turn-usage.js";
import { withTransaction } from "../db/database.js";
import { text, textOrNull, type Row } from "../db/rows.js";
import {
  Cancelled,
  type FetchLike,
  type ModelContent,
  type Provider,
  type ProviderAccount,
  type Stop,
} from "../providers/index.js";
import type { SecretStore } from "../secrets/store.js";
import { redactStoredText } from "../tools/redact.js";
import { meteredStream } from "../usage/model-usage.js";
import { toContents } from "./context.js";
import { sentResult } from "./sent-result.js";
import { estimateTokens } from "./tokens.js";

const WINDOW_FRACTION = 0.85;
const KEEP_FRACTION = 0.5;
const HISTORY_KEY = "history.tokens";
export const HISTORY_TOKENS_DEFAULT = 160_000;
const SUMMARY_RESERVE_TOKENS = 256;
const CHUNK_TOKENS = 30_000;
const SUMMARY_FRACTION = 0.2;
const SUMMARY_MIN_TOKENS = 1024;
const SUMMARY_MAX_TOKENS = 4096;

export const SUMMARY_SECTIONS = [
  "Goals",
  "Constraints and preferences",
  "Decisions",
  "Done",
  "Open work",
  "Errors and fixes",
  "Names and ids",
] as const;

const SUMMARY_SYSTEM = [
  "Summarize this conversation so a different model can continue it.",
  "The input is conversation text, earlier summaries in the template below, or both, oldest first.",
  "Merge everything into one summary. Keep every fact that is still true; when two parts disagree, the newer one wins.",
  "Keep exact names, ids, paths, numbers, and dates. Leave out greetings.",
  "Write these sections in this order, each under its heading. Write None. under a section with nothing to say.",
  "",
  ...SUMMARY_SECTIONS.map((section) => `## ${section}`),
].join("\n");

type AccountLoader = (
  db: DatabaseSync,
  secrets: SecretStore,
  accountId: string,
) => Promise<{ readonly provider: Provider; readonly account: ProviderAccount }>;

export interface CompactRequest {
  readonly conversationId: string;
  readonly turnId: string;
  readonly botId: string;
  readonly now: () => Date;
  readonly account: string;
  readonly model: string;
  readonly db: DatabaseSync;
  readonly secrets: SecretStore;
  readonly fetch: FetchLike;
  readonly loadProvider?: AccountLoader;
  readonly signal: AbortSignal;
  readonly reason: "near-window" | "too-long";
  readonly extraTokens: number;
  readonly effort?: string | null;
  readonly now: () => Date;
  readonly onFolded?: (fold: readonly StoredMessage[]) => void;
}

export function readCompaction(
  db: DatabaseSync,
  conversationId: string,
): { text: string; throughSeq: number | null } {
  const row = db
    .prepare("SELECT context_summary, summarized_through_seq FROM conversations WHERE id = ?")
    .get(conversationId);
  if (row === undefined) return { text: "", throughSeq: null };
  return {
    text: textOrNull(row, "context_summary") ?? "",
    throughSeq: integerOrNull(row, "summarized_through_seq"),
  };
}

export async function compactTurn(request: CompactRequest): Promise<boolean> {
  if (isQuick(request.db, request.conversationId)) return false;
  const stored = readCompaction(request.db, request.conversationId);
  const live = listStoredMessages(request.db, request.conversationId, stored.throughSeq);
  const limit = historyLimit(request);
  if (request.reason === "near-window" && countedTokens(stored.text, live) < limit) return false;
  const fold = rowsToFold(request.reason, live, request.turnId, limit, estimateTokens(stored.text));
  if (fold.length === 0) return false;
  if (isAborted(request.signal)) throw new Cancelled();
  const summary = await summarize(request, stored.text, fold);
  if (summary === null) return false;
  if (isAborted(request.signal)) throw new Cancelled();
  const covered = newestSeq(fold);
  if (covered <= 0) return false;
  const written = writeSummary(request.db, request.conversationId, summary, covered);
  if (written) request.onFolded?.(fold);
  return written;
}

async function summarize(request: CompactRequest, previous: string, fold: readonly StoredMessage[]): Promise<string | null> {
  try {
    const load = request.loadProvider ?? providerAccountFor;
    const loaded = await load(request.db, request.secrets, request.account);
    if (isAborted(request.signal)) throw new Cancelled();
    return await condense(loaded, request, sourceParts(previous, fold));
  } catch (error) {
    if (error instanceof Cancelled) throw error;
    if (isAborted(request.signal)) throw new Cancelled();
    return null;
  }
}

async function condense(
  loaded: { readonly provider: Provider; readonly account: ProviderAccount },
  request: CompactRequest,
  parts: readonly string[],
): Promise<string | null> {
  const maxTokens = summaryBudget(parts);
  let texts = parts;
  do {
    const chunks = packChunks(texts);
    if (texts !== parts && chunks.length >= texts.length) return null;
    const next: string[] = [];
    for (const chunk of chunks) {
      const summary = await readSummary(loaded, request, chunk, maxTokens);
      if (summary === null) return null;
      next.push(summary);
    }
    texts = next;
  } while (texts.length > 1);
  return texts[0] ?? null;
}

function summaryBudget(parts: readonly string[]): number {
  let tokens = 0;
  for (const part of parts) tokens += estimateTokens(part);
  return Math.min(SUMMARY_MAX_TOKENS, Math.max(SUMMARY_MIN_TOKENS, Math.ceil(tokens * SUMMARY_FRACTION)));
}

function packChunks(parts: readonly string[]): string[] {
  const chunks: string[] = [];
  let current: string[] = [];
  let used = 0;
  for (const piece of parts.flatMap(splitPart)) {
    const tokens = estimateTokens(piece);
    if (current.length > 0 && used + tokens > CHUNK_TOKENS) {
      chunks.push(current.join("\n\n"));
      current = [];
      used = 0;
    }
    current.push(piece);
    used += tokens;
  }
  if (current.length > 0) chunks.push(current.join("\n\n"));
  return chunks;
}

function splitPart(part: string): string[] {
  const pieces: string[] = [];
  let start = 0;
  while (start < part.length) {
    let end = Math.min(part.length, start + CHUNK_TOKENS * 4);
    let tokens = estimateTokens(part.slice(start, end));
    while (tokens > CHUNK_TOKENS) {
      end = start + Math.max(1, Math.floor(((end - start) * CHUNK_TOKENS) / tokens));
      tokens = estimateTokens(part.slice(start, end));
    }
    pieces.push(part.slice(start, end));
    start = end;
  }
  return pieces;
}

async function readSummary(
  loaded: { readonly provider: Provider; readonly account: ProviderAccount },
  request: CompactRequest,
  source: string,
  maxTokens: number,
): Promise<string | null> {
  let text = "";
  let stop: Stop | null = null;
  for await (const event of meteredStream(
    { db: request.db, now: request.now, kind: "compaction", bot: request.botId, conversation: request.conversationId, turn: request.turnId },
    loaded,
    {
      model: request.model,
      system: SUMMARY_SYSTEM,
      messages: [{ role: "user", text: source }],
      maxTokens,
      signal: request.signal,
      ...(request.effort === undefined || request.effort === null || request.effort.length === 0
        ? {}
        : { effort: request.effort }),
    },
    { fetch: request.fetch },
  )) {
    if (isAborted(request.signal)) throw new Cancelled();
    switch (event.type) {
      case "text":
        text += event.text;
        break;
      case "done":
        if (stop === null) stop = event.stop;
        break;
      case "text_taken":
        text = "";
        break;
      case "usage":
      case "tool_call":
      case "activity":
        break;
      default: {
        const unreachable: never = event;
        throw new Error(`unhandled model event ${JSON.stringify(unreachable)}`);
      }
    }
  }
  if (stop === null || failedStop(stop)) return null;
  const summary = redactStoredText(text).trim();
  return summary.length === 0 ? null : summary;
}

function writeSummary(db: DatabaseSync, conversationId: string, summary: string, throughSeq: number): boolean {
  return withTransaction(db, () => {
    const updated = db
      .prepare(
        `UPDATE conversations
         SET context_summary = ?, summarized_through_seq = ?
         WHERE id = ? AND (summarized_through_seq IS NULL OR summarized_through_seq < ?)`,
      )
      .run(summary, throughSeq, conversationId, throughSeq);
    return Number(updated.changes) > 0;
  });
}

export function historyTokensSetting(db: DatabaseSync): number {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(HISTORY_KEY);
  if (row === undefined) return HISTORY_TOKENS_DEFAULT;
  const parsed = parse(historyTokens, JSON.parse(text(row, "value")) as unknown);
  return parsed.ok ? parsed.value : HISTORY_TOKENS_DEFAULT;
}

export function writeHistoryTokens(db: DatabaseSync, tokens: number): boolean {
  if (historyTokensSetting(db) === tokens) return false;
  db.prepare(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
  ).run(HISTORY_KEY, JSON.stringify(tokens));
  return true;
}

function historyLimit(request: CompactRequest): number {
  const budget = historyTokensSetting(request.db);
  const window = contextWindow(request.db, request.account, request.model);
  if (window === null) return budget;
  return Math.min(budget, Math.floor(window * WINDOW_FRACTION) - request.extraTokens);
}

function rowsToFold(
  reason: CompactRequest["reason"],
  live: readonly StoredMessage[],
  turnId: string,
  limit: number,
  summaryTokens: number,
): StoredMessage[] {
  const open = live.filter((row) => row.message.turn !== turnId);
  if (reason === "too-long") return open;
  let protectedTokens = 0;
  for (const row of live) {
    if (row.message.turn === turnId) protectedTokens += rowTokens(row);
  }
  const budget = Math.floor(limit * KEEP_FRACTION) - SUMMARY_RESERVE_TOKENS - summaryTokens - protectedTokens;
  let used = 0;
  let start = open.length;
  while (start > 0) {
    const row = open[start - 1];
    if (row === undefined) break;
    const next = used + rowTokens(row);
    if (next > budget) break;
    used = next;
    start -= 1;
  }
  while (start > 0 && start < open.length && sameTurn(open[start - 1], open[start])) start += 1;
  return open.slice(0, start);
}

function sameTurn(left: StoredMessage | undefined, right: StoredMessage | undefined): boolean {
  const turn = left?.message.turn ?? null;
  return turn !== null && turn === (right?.message.turn ?? null);
}

function sourceParts(previous: string, fold: readonly StoredMessage[]): string[] {
  return [previous, ...toContents(fold).map(renderContent)].filter((part) => part.length > 0);
}

function renderContent(content: ModelContent): string {
  switch (content.role) {
    case "user":
    case "tool":
      return content.text;
    case "assistant": {
      const calls = (content.toolCalls ?? []).map((call) => `${call.name} ${call.arguments}`);
      return [content.text, ...calls].filter((part) => part.length > 0).join("\n");
    }
    default: {
      const unreachable: never = content;
      throw new Error(`unhandled content ${JSON.stringify(unreachable)}`);
    }
  }
}

function contextWindow(db: DatabaseSync, account: string, model: string): number | null {
  const row = db.prepare("SELECT context_size FROM models WHERE account_id = ? AND model_id = ?").get(account, model);
  if (row === undefined) return null;
  return integerOrNull(row, "context_size");
}

function countedTokens(summary: string, rows: readonly StoredMessage[]): number {
  let total = estimateTokens(summary);
  for (const row of rows) total += rowTokens(row);
  return total;
}

function rowTokens(row: StoredMessage): number {
  const message = row.message;
  switch (message.kind) {
    case "user":
      return estimateTokens(message.text) + estimateTokens(row.recall ?? "") + estimateTokens(row.reactions ?? "");
    case "assistant":
    case "event":
    case "card":
    case "connect":
      return estimateTokens(message.text);
    case "step": {
      return (
        estimateTokens(message.summary) +
        estimateTokens(row.step?.narration ?? "") +
        estimateTokens(sentResult(row.step?.result ?? "", message.id))
      );
    }
    default: {
      const unreachable: never = message;
      throw new Error(`unhandled message ${JSON.stringify(unreachable)}`);
    }
  }
}

function isAborted(signal: AbortSignal): boolean {
  return signal.aborted;
}

function newestSeq(rows: readonly StoredMessage[]): number {
  let seq = 0;
  for (const row of rows) {
    if (row.message.seq > seq) seq = row.message.seq;
  }
  return seq;
}

function failedStop(stop: Stop): boolean {
  switch (stop) {
    case "refusal":
    case "content_filter":
    case "context_window":
    case "error":
      return true;
    case "end":
    case "tool_use":
    case "max_tokens":
      return false;
    default: {
      const unreachable: never = stop;
      return unreachable;
    }
  }
}

function isQuick(db: DatabaseSync, conversationId: string): boolean {
  const row = db.prepare("SELECT kind FROM conversations WHERE id = ?").get(conversationId);
  return row !== undefined && row.kind === "quick";
}

function integerOrNull(row: Row, key: string): number | null {
  const value = row[key];
  if (value === null || value === undefined) return null;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) return null;
  return value;
}
