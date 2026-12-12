export interface MemoryItem {
  readonly index: number;
  readonly text: string;
  readonly date: string | null;
  readonly superseded: boolean;
  readonly raw: string;
  readonly firstLine: number;
  readonly lastLine: number;
}

export const ITEM_TEXT_CAP = 240;

const HEADING = /^\s{0,3}#{1,6}(\s|$)/;
const MARKER = /^\s*(?:[-*+]|\d+[.)])\s+/;
const AS_OF = /\s*\(as of (\d{4}-\d{2}-\d{2})\)\s*$/i;
const LEADING_DATE = /^\[(\d{4}-\d{2}-\d{2})\]\s*/;
const SUPERSEDED = /\(superseded\b/i;
const STRUCK = /^~~.+~~$/s;

export function parseItems(source: string): MemoryItem[] {
  const lines = source.split("\n");
  const items: MemoryItem[] = [];
  let open: { first: number; last: number; list: boolean } | null = null;
  const close = (): void => {
    if (open === null) return;
    items.push(itemOf(items.length, lines, open.first, open.last));
    open = null;
  };
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    if (line.trim().length === 0 || HEADING.test(line)) {
      close();
      continue;
    }
    const current: { first: number; last: number; list: boolean } | null = open;
    if (current !== null && current.list && /^\s+/.test(line) && !MARKER.test(line)) {
      current.last = index;
      continue;
    }
    close();
    open = { first: index, last: index, list: MARKER.test(line) };
  }
  close();
  return items;
}

function itemOf(index: number, lines: readonly string[], first: number, last: number): MemoryItem {
  const raw = lines.slice(first, last + 1).join("\n");
  const body = raw
    .split("\n")
    .map((line, at) => (at === 0 ? line.replace(MARKER, "") : line.trim()))
    .join(" ")
    .trim();
  const superseded = SUPERSEDED.test(body) || STRUCK.test(body);
  let text = body;
  let date: string | null = null;
  const tail = AS_OF.exec(text);
  if (tail !== null) {
    date = tail[1] ?? null;
    text = text.slice(0, tail.index).trim();
  } else {
    const head = LEADING_DATE.exec(text);
    if (head !== null) {
      date = head[1] ?? null;
      text = text.slice(head[0].length).trim();
    }
  }
  return { index, text, date, superseded, raw, firstLine: first, lastLine: last };
}

export function activeItems(source: string): MemoryItem[] {
  return parseItems(source).filter((item) => !item.superseded);
}

export function activeText(source: string): string {
  const retired = parseItems(source).filter((item) => item.superseded);
  if (retired.length === 0) return source;
  return withoutLines(source, retired);
}

export function itemKey(text: string): string {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(" ");
}

function itemLine(text: string, date: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  const clipped = clean.length <= ITEM_TEXT_CAP ? clean : clean.slice(0, ITEM_TEXT_CAP);
  return `- ${clipped} (as of ${date})`;
}

export function addItem(source: string, text: string, date: string): { readonly text: string; readonly added: boolean } {
  const key = itemKey(text);
  if (key.length === 0) return { text: source, added: false };
  if (activeItems(source).some((item) => itemKey(item.text) === key)) return { text: source, added: false };
  return { text: appendLine(source, itemLine(text, date)), added: true };
}

export function retireItem(
  source: string,
  index: number,
  date: string,
  by: string,
): { readonly facts: string; readonly line: string } | null {
  const item = parseItems(source).find((candidate) => candidate.index === index);
  if (item === undefined || item.superseded) return null;
  const when = item.date === null ? "" : ` (as of ${item.date})`;
  const reason = by.replace(/\s+/g, " ").trim().slice(0, ITEM_TEXT_CAP);
  const line = `- ${item.text}${when} (superseded ${date}${reason.length === 0 ? "" : `: ${reason}`})`;
  return { facts: withoutLines(source, [item]), line };
}

export function appendLine(source: string, line: string): string {
  if (source.length === 0) return `${line}\n`;
  return `${source.endsWith("\n") ? source : `${source}\n`}${line}\n`;
}

function newestFirst(items: readonly MemoryItem[]): MemoryItem[] {
  let carried = "";
  const dated = items.map((item) => {
    if (item.date !== null && item.date > carried) carried = item.date;
    return { item, date: item.date ?? carried };
  });
  return dated
    .sort((left, right) => (left.date === right.date ? right.item.index - left.item.index : left.date < right.date ? 1 : -1))
    .map((entry) => entry.item);
}

export function selectFacts(source: string, cap: number): { readonly text: string; readonly left: readonly MemoryItem[] } {
  if (source.length <= cap) return { text: source, left: [] };
  const items = activeItems(source);
  const kept = new Set<number>();
  let used = 0;
  for (const item of newestFirst(items)) {
    const cost = item.raw.length + (kept.size === 0 ? 0 : 1);
    if (used + cost > cap) {
      if (kept.size === 0) return { text: item.raw.slice(0, cap), left: items.filter((other) => other !== item) };
      break;
    }
    used += cost;
    kept.add(item.index);
  }
  return {
    text: items
      .filter((item) => kept.has(item.index))
      .map((item) => item.raw)
      .join("\n"),
    left: items.filter((item) => !kept.has(item.index)),
  };
}

function withoutLines(source: string, items: readonly MemoryItem[]): string {
  const drop = new Set<number>();
  for (const item of items) {
    for (let line = item.firstLine; line <= item.lastLine; line += 1) drop.add(line);
  }
  return source
    .split("\n")
    .filter((_, index) => !drop.has(index))
    .join("\n");
}
