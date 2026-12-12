export const CLAUDE_SDK_ENGINE = "claude-sdk";

type AccountRoute = {
  readonly kind: string;
  readonly provider: string;
};

type ClaudeMainRoute = "sdk" | "acp" | "http";

type ClaudeWorkerRoute = "sdk" | "cli";

function isAnthropicKeyAccount(account: AccountRoute): boolean {
  return account.kind === "api-key" && account.provider === "anthropic";
}

function isClaudeSubscription(account: AccountRoute): boolean {
  return (account.kind === "agent" || account.kind === "subscription") && account.provider === "claude";
}

export function claudeMainRoute(account: AccountRoute): ClaudeMainRoute {
  if (isAnthropicKeyAccount(account)) return "sdk";
  if (isClaudeSubscription(account)) return "acp";
  return "http";
}

export function claudeWorkerRoute(account: AccountRoute | null, forceCli: boolean): ClaudeWorkerRoute {
  if (forceCli || account === null) return "cli";
  return isAnthropicKeyAccount(account) ? "sdk" : "cli";
}

export function isSdkWorkerEngine(engine: string | null | undefined): boolean {
  return engine === CLAUDE_SDK_ENGINE;
}
