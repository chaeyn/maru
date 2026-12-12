interface PaneReply {
  readonly head: string;
  readonly text: string;
}

const MARKS = new Set(["●", "⏺"]);
const SPINNERS = new Set(["·", "✢", "✳", "✶", "✻", "✽", "∙", "•", "*", "⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"]);
const INDENT = "  ";
const TOOL_HEAD = /^[A-Za-z][\w.:-]*\(/;
const TOOL_RESULT = "⎿";
const KEEP_BREAK = /^(?:[-*•+] |\d+[.)] |#|\||```|>)/;
const HEAD_CHARS = 40;

export function paneReply(pane: string): PaneReply | null {
  const lines = pane.split("\n").map((line) => line.trimEnd());
  const spinner = lastSpinnerLine(lines);
  if (spinner < 0) return null;
  const start = blockStart(lines, spinner);
  if (start < 0) return null;
  const first = lines[start] ?? "";
  const head = first.slice(first.indexOf(" ") + 1).trim();
  const body = lines.slice(start + 1, spinner).map((line) => (line.startsWith(INDENT) ? line.slice(INDENT.length) : line));
  if (head === "" || TOOL_HEAD.test(head)) return null;
  if (body.some((line) => line.trimStart().startsWith(TOOL_RESULT))) return null;
  const parts = [head, ...body];
  while (parts.length > 0 && parts[parts.length - 1]?.trim() === "") parts.pop();
  if (parts.length === 1 && head.endsWith("…")) return null;
  return { head: head.slice(0, HEAD_CHARS), text: unwrap(parts) };
}

export function squashReply(text: string): string {
  return text.replace(/[\s*_`#>~|•●-]/g, "");
}

function lastSpinnerLine(lines: readonly string[]): number {
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index] ?? "";
    if (isSpinner(line)) return index;
  }
  return -1;
}

function isSpinner(line: string): boolean {
  if (line.startsWith(" ")) return false;
  const point = line.codePointAt(0);
  if (point === undefined) return false;
  const glyph = String.fromCodePoint(point);
  if (!SPINNERS.has(glyph)) return false;
  const rest = line.slice(glyph.length);
  return rest.startsWith(" ") && rest.includes("…");
}

function blockStart(lines: readonly string[], spinner: number): number {
  for (let index = spinner - 1; index >= 0; index -= 1) {
    const line = lines[index] ?? "";
    if (line === "" || line.startsWith(INDENT)) continue;
    const point = line.codePointAt(0);
    const glyph = point === undefined ? "" : String.fromCodePoint(point);
    return MARKS.has(glyph) && line.slice(glyph.length).startsWith(" ") ? index : -1;
  }
  return -1;
}

function unwrap(lines: readonly string[]): string {
  let text = "";
  let blank = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (line === "") {
      blank = text !== "";
      continue;
    }
    if (text === "") text = line;
    else if (blank) text += `\n\n${line}`;
    else if (KEEP_BREAK.test(line) || /^\s{2,}/.test(raw)) text += `\n${line}`;
    else text += ` ${line}`;
    blank = false;
  }
  return text;
}
