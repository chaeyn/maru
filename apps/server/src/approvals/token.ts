import { randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { readBot } from "../bots/bots.js";
import { MethodError } from "../protocol/errors.js";
import type { Caller } from "../protocol/dispatch.js";

export {   TURN_TOKEN_ENV, TURN_TOKEN_HEADER } from "./constants.js";

interface TurnGrant {
  readonly token: string;
  readonly turnId: string;
  readonly botId: string;
  readonly conversationId: string;
}

const byToken = new Map<string, TurnGrant>();
const byTurn = new Map<string, string>();
const turnEnds = new Map<string, Set<() => void>>();

export function beginTurnToken(input: {
  readonly turnId: string;
  readonly botId: string;
  readonly conversationId: string;
}): string {
  const previous = byTurn.get(input.turnId);
  if (previous !== undefined) byToken.delete(previous);
  const token = randomBytes(32).toString("base64url");
  const grant: TurnGrant = {
    token,
    turnId: input.turnId,
    botId: input.botId,
    conversationId: input.conversationId,
  };
  byToken.set(token, grant);
  byTurn.set(input.turnId, token);
  return token;
}

export function endTurnToken(turnId: string): void {
  const token = byTurn.get(turnId);
  if (token !== undefined) {
    byTurn.delete(turnId);
    byToken.delete(token);
  }
  const hooks = turnEnds.get(turnId);
  turnEnds.delete(turnId);
  if (hooks === undefined) return;
  for (const hook of hooks) hook();
}

export function tokenForTurn(turnId: string): string | null {
  return byTurn.get(turnId) ?? null;
}

function grantForToken(token: string): TurnGrant | null {
  return byToken.get(token) ?? null;
}

export function listenTurnEnd(turnId: string, fn: () => void): () => void {
  let hooks = turnEnds.get(turnId);
  if (hooks === undefined) {
    hooks = new Set();
    turnEnds.set(turnId, hooks);
  }
  hooks.add(fn);
  return () => {
    hooks.delete(fn);
  };
}

export function assertTurnConversation(expectedConversationId: string, conversationId: string): void {
  if (conversationId !== expectedConversationId) {
    throw new MethodError("forbidden", "the turn token is for a different conversation");
  }
}

export function callerFromToken(db: DatabaseSync, header: string | null): Caller {
  if (header === null) return { kind: "local" };
  if (header.length === 0) throw new MethodError("unauthorized", "the turn token is not valid");
  const grant = grantForToken(header);
  if (grant === null) throw new MethodError("unauthorized", "the turn token is not valid");
  const bot = readBot(db, grant.botId);
  if (bot === null) throw new MethodError("unauthorized", "the turn token is not valid");
  return {
    kind: "bot",
    botId: grant.botId,
    conversationId: grant.conversationId,
    turnId: grant.turnId,
    orchestrator: bot.orchestrator,
  };
}
