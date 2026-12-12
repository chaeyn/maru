import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { Result } from "@chaeyn/maru-protocol";
import type { AccountLog } from "../accounts/accounts.js";
import { botMessageName } from "./bot-name.js";
import { readBot } from "../bots/bots.js";
import { exchangeForDelivery } from "../bots/exchange.js";
import {
  EXCHANGE_CAP,
  EXCHANGE_CAP_REASON,
  exchangeTurnCount,
  insertExchangeLimit,
  logSkippedExchange,
} from "../bots/exchange-cap.js";
import { insertMessage, queuePlace } from "../conversations/messages.js";
import { appendEvent, withTransaction } from "../db/database.js";
import { text, textOrNull } from "../db/rows.js";
import { onBotTurnEnded, startTurn, type LoopHost } from "../loop/engine.js";
import { MethodError } from "../protocol/errors.js";
import type { Caller } from "../protocol/dispatch.js";

type DeliveryHost = LoopHost & { readonly log?: AccountLog };

type BotMessageRequest = {
  readonly caller: Caller;
  readonly bot: string;
  readonly text: string;
  readonly key: string;
  readonly from?: string;
  readonly urgent?: boolean;
};

type HandoffDelivery = {
  readonly source: string;
};

type ResolvedBotMessage = {
  readonly senderId: string;
  readonly bot: string;
  readonly text: string;
  readonly key: string;
  readonly handoff?: HandoffDelivery;
  readonly urgent?: boolean;
};

type BotMessageInput = BotMessageRequest | ResolvedBotMessage;

type HandoffAnswer = (host: LoopHost, turnId: string, text: string) => boolean;

let handoffAnswer: HandoffAnswer | null = null;

export function onHandoffAnswer(next: HandoffAnswer): void {
  handoffAnswer = next;
}

type BotMessageResult = Result<"bot.message">;

export function deliverBotMessage(host: DeliveryHost, input: BotMessageInput): BotMessageResult {
  const outcome = withTransaction(host.db, () => deliverOnce(host, input));
  if (outcome.skippedExchange !== null) logSkippedExchange(host.log, outcome.skippedExchange);
  return outcome.result;
}

function deliverBotAnswer(host: LoopHost, turnId: string, text: string): void {
  if (handoffAnswer?.(host, turnId, text) === true) return;
  const from = botMessageFrom(host.db, turnId);
  if (from === null) return;
  const senderId = botIdForTurn(host.db, turnId);
  if (senderId === null || readBot(host.db, senderId) === null || readBot(host.db, from) === null) return;
  deliverBotMessage(host, { senderId, bot: from, text, key: `reply:${turnId}` });
}

onBotTurnEnded(deliverBotAnswer);

function deliverOnce(host: DeliveryHost, input: BotMessageInput): {
  readonly result: BotMessageResult;
  readonly skippedExchange: string | null;
} {
  const senderId = senderOf(input);
  if (!("senderId" in input) && input.caller.kind === "bot" && !input.key.startsWith("reply:")) {
    const inboundFrom = handoffSender(host.db, input.caller.turnId);
    if (inboundFrom !== null && inboundFrom === input.bot) {
      throw new MethodError("invalid_params", "A handoff cannot mention the sender back.");
    }
  }
  if (input.text.trim().length === 0) throw new MethodError("invalid_params", "a message needs text");
  const sender = readBot(host.db, senderId);
  if (sender === null) throw new MethodError("not_found", `no bot ${senderId}`);
  const recipient = readBot(host.db, input.bot);
  if (recipient === null) throw new MethodError("not_found", `no bot ${input.bot}`);
  if (recipient.id === sender.id) throw new MethodError("invalid_params", "a bot cannot message itself");
  const existing = messageForKey(host.db, input.key);
  if (existing !== null) return { result: existing, skippedExchange: null };
  const conversationId = mainConversation(host.db, recipient.id);
  const messageId = randomUUID();
  const relay = "handoff" in input ? input.handoff : undefined;
  const body = messageText(sender.name, relay === undefined ? input.text : `For the user\n${input.text}`);
  const createdAt = host.now().toISOString();
  const marked = exchangeForDelivery(host.db, input.key, sender.id, recipient.id);
  const count = exchangeTurnCount(host.db, marked.id);
  insertMessage(host.db, {
    id: messageId,
    conversationId,
    kind: "event",
    authorBotId: sender.id,
    turnId: null,
    text: body,
    data: {
      type: "bot-message",
      from: sender.id,
      key: input.key,
      exchange: marked,
      ...(relay === undefined ? {} : { forUser: true, handoff: { source: relay.source, reply: null } }),
      ...(input.urgent === true ? { urgent: true } : {}),
    },
    createdAt,
    unread: false,
  });
  let turn: string | null = null;
  if (count < EXCHANGE_CAP) {
    turn = startTurn(host, { conversationId, trigger: "bot", prompt: body, interrupt: input.urgent === true }).turn;
    host.db.prepare("UPDATE messages SET turn_id = ? WHERE id = ?").run(turn, messageId);
  } else {
    insertExchangeLimit(host.db, conversationId, createdAt);
  }
  appendEvent(host.db, { type: "message", ref: messageId, createdAt });
  return { result: deliveryState(host.db, messageId, turn), skippedExchange: turn === null ? marked.id : null };
}

function deliveryState(db: DatabaseSync, message: string, turn: string | null): BotMessageResult {
  if (turn === null) return { message, turn, state: "refused", reason: EXCHANGE_CAP_REASON };
  const place = queuePlace(db, turn);
  if (place === null) return { message, turn, state: "started" };
  return { message, turn, state: "queued", ...place };
}

function senderOf(input: BotMessageInput): string {
  if ("senderId" in input) return input.senderId;
  if (input.caller.kind === "bot") {
    if (input.from !== undefined && input.from !== input.caller.botId) {
      throw new MethodError("forbidden", "a bot cannot post as another");
    }
    return input.caller.botId;
  }
  if (input.from === undefined) throw new MethodError("invalid_params", "a message needs a sending bot");
  return input.from;
}

function messageText(name: string, body: string): string {
  return `Message from ${botMessageName(name)}\n${body}`;
}

function messageForKey(db: DatabaseSync, key: string): BotMessageResult | null {
  const row = db
    .prepare(
      `SELECT id, turn_id FROM messages
       WHERE kind = 'event' AND json_extract(data, '$.type') = 'bot-message' AND json_extract(data, '$.key') = ?
       ORDER BY rowid ASC
       LIMIT 1`,
    )
    .get(key);
  if (row === undefined) return null;
  return deliveryState(db, text(row, "id"), textOrNull(row, "turn_id"));
}

function mainConversation(db: DatabaseSync, botId: string): string {
  const row = db
    .prepare("SELECT id FROM conversations WHERE bot_id = ? AND kind = 'main' ORDER BY created_at, id LIMIT 1")
    .get(botId);
  if (row === undefined) throw new MethodError("not_found", `no main conversation for ${botId}`);
  return text(row, "id");
}

function botIdForTurn(db: DatabaseSync, turnId: string): string | null {
  const row = db
    .prepare(
      `SELECT c.bot_id AS bot_id FROM turns t
       JOIN conversations c ON c.id = t.conversation_id
       WHERE t.id = ?`,
    )
    .get(turnId);
  if (row === undefined) return null;
  return text(row, "bot_id");
}

function handoffSender(db: DatabaseSync, turnId: string): string | null {
  const rows = db.prepare("SELECT data FROM messages WHERE turn_id = ? AND kind = 'event'").all(turnId);
  for (const row of rows) {
    const data = recordOf(text(row, "data"));
    if (data["type"] !== "bot-message") continue;
    const relay = recordOrNull(data["handoff"]);
    if (relay === null || typeof relay["source"] !== "string") continue;
    const from = data["from"];
    if (typeof from === "string" && from.length > 0) return from;
  }
  return null;
}

function recordOrNull(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function botMessageFrom(db: DatabaseSync, turnId: string): string | null {
  const rows = db.prepare("SELECT data FROM messages WHERE turn_id = ? AND kind = 'event'").all(turnId);
  for (const row of rows) {
    const data = recordOf(text(row, "data"));
    if (data["type"] !== "bot-message") continue;
    const from = data["from"];
    if (typeof from === "string" && from.length > 0) return from;
  }
  return null;
}

function recordOf(value: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(value);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("stored bot message data is not an object");
  }
  return parsed as Record<string, unknown>;
}
