import { randomUUID } from "node:crypto";
import { isAbsolute, resolve } from "node:path";
import type { VaultStatus } from "@chaeyn/maru-protocol";
import { UsageError } from "../daemon/errors.js";
import { callMethod } from "./client.js";

export type VaultArgs = { readonly action: "status" } | { readonly action: "use"; readonly path: string; readonly initGit: boolean; readonly bring: boolean };

export const VAULT_USAGE = `  vault                                print the notes vault folder
  vault use <folder> [--init-git] [--bring]
                                       use an existing folder as the notes vault; --bring copies the current notes into it
`;

export function parseVaultArgs(argv: readonly string[], cwd: string = process.cwd()): VaultArgs {
  const [action, ...rest] = argv;
  if (action === undefined || action === "status") {
    if (rest.length > 0) throw new UsageError("maru vault takes no arguments");
    return { action: "status" };
  }
  if (action !== "use") throw new UsageError("usage: maru vault | maru vault use <folder> [--init-git] [--bring]");
  let path: string | undefined;
  let initGit = false;
  let bring = false;
  for (const token of rest) {
    if (token === "--init-git") {
      initGit = true;
      continue;
    }
    if (token === "--bring") {
      bring = true;
      continue;
    }
    if (token.startsWith("-")) throw new UsageError(`unknown option ${token}`);
    if (path !== undefined) throw new UsageError("give one folder");
    path = token;
  }
  if (path === undefined || path.length === 0) throw new UsageError("usage: maru vault use <folder> [--init-git] [--bring]");
  return { action: "use", path: isAbsolute(path) ? path : resolve(cwd, path), initGit, bring };
}

export async function runVault(args: VaultArgs, socketPath: string, env?: NodeJS.ProcessEnv): Promise<string> {
  if (args.action === "status") return describe(await callMethod(socketPath, "vault.status", {}, undefined, env));
  const status = await callMethod(
    socketPath,
    "vault.use",
    { path: args.path, key: randomUUID(), ...(args.initGit ? { initGit: true } : {}), ...(args.bring ? { bring: true } : {}) },
    undefined,
    env,
  );
  return describe(status);
}

function describe(status: VaultStatus): string {
  const git = status.git ? "every change is a git commit" : "changes are not committed (git is not available)";
  return `${status.path}\n${String(status.notes)} notes, ${git}\n${runLine(status.lastRun)}\n`;
}

export function runLine(run: VaultStatus["lastRun"]): string {
  if (run === undefined) return "Tidying has not run yet";
  const plural = (count: number, word: string): string => `${String(count)} ${word}${count === 1 ? "" : "s"}`;
  const tokens = run.inputTokens + run.outputTokens;
  const parts = [`${plural(run.seen, "note")} seen`, `${plural(run.written, "note")} written`, plural(run.proposals, "proposal")];
  if (tokens > 0) parts.push(plural(tokens, "token"));
  const when = `${run.ended.slice(0, 16).replace("T", " ")} UTC`;
  return `Last ${run.kind} run ${when}: ${parts.join(", ")}${run.error === undefined ? "" : `; failed: ${run.error}`}`;
}
