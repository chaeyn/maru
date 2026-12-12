import { redactStoredText } from "../tools/redact.js";

const REDACTED = "[redacted]";

const PEM_BLOCK = /-----BEGIN [A-Z0-9 ]+-----[\s\S]*?(?:-----END [A-Z0-9 ]+-----|$)/g;
const TOKENS: readonly RegExp[] = [
  /\bgh[opusr]_[A-Za-z0-9]{20,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bsk-[A-Za-z0-9_-]{20,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
];
const LITERAL_MIN = 6;
const PIECES_MAX = 500;

export function redactDeviceText(text: string, literals: readonly string[] = []): string {
  let next = maskLiterals(text, literals);
  next = next.replace(PEM_BLOCK, REDACTED);
  for (const pattern of TOKENS) next = next.replace(pattern, REDACTED);
  return redactStoredText(next);
}

function maskLiterals(text: string, literals: readonly string[]): string {
  const pieces = piecesOf(literals);
  let next = text;
  for (const literal of pieces) next = next.split(literal).join(REDACTED);
  return maskCutPrefixes(next, pieces);
}

function maskCutPrefixes(text: string, pieces: readonly string[]): string {
  let next = text;
  for (const piece of pieces) {
    const head = piece.slice(0, LITERAL_MIN);
    let from = 0;
    while (from <= next.length - LITERAL_MIN) {
      const at = next.indexOf(head, from);
      if (at < 0) break;
      let length = LITERAL_MIN;
      while (length < piece.length && at + length < next.length && next.charCodeAt(at + length) === piece.charCodeAt(length)) {
        length += 1;
      }
      if (at + length === next.length && length < piece.length) {
        next = `${next.slice(0, at)}${REDACTED}`;
        break;
      }
      from = at + 1;
    }
  }
  return next;
}

function piecesOf(literals: readonly string[]): string[] {
  const pieces = new Set<string>();
  for (const literal of literals) {
    const whole = literal.trim();
    if (whole.length >= LITERAL_MIN) pieces.add(whole);
    for (const line of whole.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed.length >= LITERAL_MIN) pieces.add(trimmed);
    }
  }
  return [...pieces].sort((left, right) => right.length - left.length).slice(0, PIECES_MAX);
}
