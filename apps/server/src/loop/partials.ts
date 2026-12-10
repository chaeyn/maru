export const PARTIAL_SAVE_MS = 500;

export interface LivePartial {
  readonly message: string;
  readonly text: string;
}

interface Held extends LivePartial {
  readonly savedAt: number;
}

const live = new Map<string, Held>();

export function livePartial(turnId: string): LivePartial | null {
  const held = live.get(turnId);
  return held === undefined ? null : { message: held.message, text: held.text };
}

export function holdPartial(turnId: string, partial: LivePartial, now: number): boolean {
  const savedAt = live.get(turnId)?.savedAt;
  const due = savedAt === undefined || now - savedAt >= PARTIAL_SAVE_MS;
  live.set(turnId, { ...partial, savedAt: due ? now : savedAt });
  return due;
}

export function dropPartial(turnId: string): void {
  live.delete(turnId);
}

const liveCards = new Map<string, string>();

export function holdCardText(cardId: string, text: string): void {
  liveCards.set(cardId, text);
}

export function liveCardText(cardId: string): string | null {
  return liveCards.get(cardId) ?? null;
}

export function takeCardText(cardId: string): string | null {
  const text = liveCardText(cardId);
  liveCards.delete(cardId);
  return text;
}
