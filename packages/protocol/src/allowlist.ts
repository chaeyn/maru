export interface AllowRule {
  readonly include: string;
  readonly exclude?: readonly string[];
}

export const CLAUDE_CODE_ALLOW: readonly AllowRule[] = [
  { include: "CLAUDE.md" },
  { include: "projects/*/*.jsonl" },
  { include: "projects/*/*/subagents/*.jsonl" },
  { include: "projects/*/memory/*.md" },
  { include: "skills/*/**", exclude: ["skills/synced/**"] },
  { include: "commands/**/*.md" },
];

export const CODEX_ALLOW: readonly AllowRule[] = [
  { include: "AGENTS.md" },
  { include: "session_index.jsonl" },
  { include: "sessions/*/*/*/rollout-*.jsonl" },
  { include: "archived_sessions/rollout-*.jsonl" },
  { include: "memories/**/*.md" },
  { include: "skills/*/**", exclude: ["skills/.system/**"] },
  { include: "prompts/*.md" },
];

export const GROK_BOT_ALLOW: readonly AllowRule[] = [
  { include: "deleted-agents.json" },
  { include: "agents/*/profile.json" },
  { include: "workflows/*/**" },
];


export function matchesAllowlist(relativePath: string, rules: readonly AllowRule[]): boolean {
  const normalized = relativePath.replaceAll("\\", "/");
  if (normalized.startsWith("/") || normalized.split("/").some((part) => part.length === 0 || part === "." || part === "..")) {
    return false;
  }
  for (const rule of rules) {
    if (!globMatch(rule.include, normalized)) continue;
    const excluded = rule.exclude;
    if (excluded !== undefined && excluded.some((pattern) => globMatch(pattern, normalized))) continue;
    return true;
  }
  return false;
}

function globMatch(pattern: string, path: string): boolean {
  return matchParts(pattern.split("/"), path.split("/"));
}

function matchParts(pattern: readonly string[], parts: readonly string[]): boolean {
  if (pattern.length === 0) return parts.length === 0;
  const head = pattern[0];
  if (head === undefined) return false;
  const rest = pattern.slice(1);
  if (head === "**") {
    if (matchParts(rest, parts)) return true;
    if (parts.length === 0) return false;
    return matchParts(pattern, parts.slice(1));
  }
  const part = parts[0];
  if (part === undefined || !segmentMatch(head, part)) return false;
  return matchParts(rest, parts.slice(1));
}

function segmentMatch(pattern: string, part: string): boolean {
  let expression = "^";
  for (const char of pattern) {
    if (char === "*") expression += ".*";
    else if ("\\.+^${}()|[]".includes(char)) expression += `\\${char}`;
    else expression += char;
  }
  return new RegExp(`${expression}$`).test(part);
}
