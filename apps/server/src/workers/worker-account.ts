import type { DatabaseSync } from "node:sqlite";
import type { Account, Worker } from "@chaeyn/maru-protocol";
import { listAccounts, readAccount } from "../accounts/accounts.js";
import { claudeAccountEnv, hasClaudeHome } from "../accounts/claude-homes.js";
import { readAccountUsage } from "../accounts/usage.js";
import { workerEngineName } from "../engines/followers.js";
import { MethodError } from "../protocol/errors.js";
import { claudeLimitFromUsage, claudeUsageLeft } from "../providers/agent/usage.js";

export type ClaudeAccount = Extract<Account, { kind: "subscription" }> & { readonly engine: "claude" };

export const ACCOUNT_ON_PRIMARY = "A Worker with an account runs on the main device for now, where the account folders are.";

export function workerAccountEnv(worker: Pick<Worker, "account">): Readonly<Record<string, string>> {
  return worker.account === undefined ? {} : claudeAccountEnv(worker.account);
}

export function claudeAccountFor(db: DatabaseSync, engine: string | null | undefined, id: string): ClaudeAccount {
  if (workerEngineName(engine ?? null) !== "claude") {
    throw new MethodError("invalid_params", "an account goes only to a Claude Code Worker");
  }
  const account = readAccount(db, id);
  if (account === null) throw new MethodError("not_found", `no account ${id}`);
  if (account.kind !== "subscription" || account.engine !== "claude") {
    throw new MethodError("invalid_params", `${account.label} is not a Claude subscription`);
  }
  return { ...account, engine: "claude" };
}

export function claudeAccounts(db: DatabaseSync): ClaudeAccount[] {
  return listAccounts(db).accounts.flatMap((account) =>
    account.kind === "subscription" && account.engine === "claude" ? [{ ...account, engine: "claude" as const }] : [],
  );
}

export function workerClaudeAccount(db: DatabaseSync, worker: Pick<Worker, "account">): ClaudeAccount | null {
  const accounts = claudeAccounts(db);
  if (worker.account !== undefined) return accounts.find((account) => account.id === worker.account) ?? null;
  return accounts.find((account) => !hasClaudeHome(account.id)) ?? null;
}

export function roomiestClaudeAccount(db: DatabaseSync, now: Date, except: string | null): ClaudeAccount | null {
  const ranked = claudeAccounts(db).flatMap((account) => {
    if (account.id === except || account.status !== "signed-in") return [];
    const usage = readAccountUsage(db, account.id, now);
    if (claudeLimitFromUsage(usage, now) !== null) return [];
    return [{ account, left: claudeUsageLeft(usage) ?? -1 }];
  });
  ranked.sort((a, b) => b.left - a.left);
  return ranked[0]?.account ?? null;
}
