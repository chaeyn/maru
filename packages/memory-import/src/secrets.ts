export type SecretKind =
  | "assigned-credential"
  | "bearer-token"
  | "jwt"
  | "openai-style-key"
  | "github-token"
  | "slack-token"
  | "aws-access-key"
  | "google-api-key"
  | "url-credential"
  | "cookie-header";

const PLACEHOLDER =
  /^(?:\$|<|\[|\{|\(|%|\*{3,}|x{4,}|\.{3}|…|redacted|omitted|hidden|none|null|undefined|env|생략|비밀)/i;

const ASSIGNED =
  /\b(?:api[_-]?key|apikey|access[_-]?token|refresh[_-]?token|auth[_-]?token|client[_-]?secret|secret[_-]?key|webhook[_-]?(?:key|secret|token)|token|secret|password|passwd|pwd|session[_-]?(?:id|token)|cookie|authorization)\b["']?\s*[:=]\s*["']?([^\s"',;)]{6,})/gi;

const PATTERNS: readonly (readonly [SecretKind, RegExp])[] = [
  ["bearer-token", /\bBearer\s+[A-Za-z0-9._~+/-]{16,}=*/],
  ["jwt", /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/],
  ["openai-style-key", /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}/],
  ["github-token", /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{20,})/],
  ["slack-token", /\bxox[abposr]-\d{6,}-[A-Za-z0-9-]{10,}/],
  ["aws-access-key", /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ["google-api-key", /\bAIza[0-9A-Za-z_-]{35}\b/],
  ["url-credential", /[?&](?:key|token|access_token|api_key|apikey|secret|sig)=[^\s&#]{8,}|:\/\/[^\s/:@]+:[^\s/@]{4,}@/i],
  ["cookie-header", /\b(?:Set-)?Cookie:\s*[^\s=;]+=[^\s;]{8,}/i],
];

export function findSecrets(text: string): SecretKind[] {
  const kinds = new Set<SecretKind>();
  for (const m of text.matchAll(ASSIGNED)) {
    const value = m[1] ?? "";
    if (!PLACEHOLDER.test(value) && /[0-9]/.test(value)) kinds.add("assigned-credential");
  }
  for (const [kind, re] of PATTERNS) if (re.test(text)) kinds.add(kind);
  return [...kinds];
}

type StringLeaf = { field: string; value: string };

export function* stringLeaves(value: unknown, field = ""): Generator<StringLeaf> {
  if (typeof value === "string") {
    yield { field, value };
  } else if (Array.isArray(value)) {
    for (const [i, v] of value.entries()) yield* stringLeaves(v, `${field}[${String(i)}]`);
  } else if (typeof value === "object" && value !== null) {
    for (const [k, v] of Object.entries(value)) yield* stringLeaves(v, field ? `${field}.${k}` : k);
  }
}
