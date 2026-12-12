const SHORT_NAMES: Readonly<Record<string, string>> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  google: "Google",
  xai: "xAI",
  openrouter: "OpenRouter",
  "openai-compatible": "OpenAI-compatible",
  claude: "Claude",
  chatgpt: "ChatGPT",
  codex: "Codex",
  copilot: "GitHub Copilot",
  kiro: "Kiro",
  auggie: "Auggie",
  grok: "Grok",
  antigravity: "Antigravity",
  cursor: "Cursor",
};

export function derivedAccountLabel(provider: string): string {
  return SHORT_NAMES[provider] ?? "Account";
}

type UnsignedSignIn =
  | { readonly kind: "chatgpt"; readonly label: string }
  | { readonly kind: "claude" }
  | { readonly kind: "api-key" };

export function unsignedSignIn(existingKind: string | undefined, existingLabel: string | undefined): UnsignedSignIn {
  if (existingKind === "api-key") return { kind: "api-key" };
  if (existingKind === "subscription") return { kind: "claude" };
  if (existingKind === "chatgpt") return { kind: "chatgpt", label: existingLabel?.trim() || derivedAccountLabel("chatgpt") };
  return { kind: "chatgpt", label: derivedAccountLabel("chatgpt") };
}
