import { spawn } from "node:child_process";
import { ENGINES } from "../engines/worker.js";
import { claudeAccountEnv } from "./claude-homes.js";
import { MethodError } from "../protocol/errors.js";
import {
  cleanOutput,
  closeSignIn,
  closeSignIns,
  lastOutputLine,
  openSignIn,
  pendingSignIn,
  releaseSignIn,
  signInKey,
  waitForSignIn,
  requireEngineCommand,
  SILENT_PROGRESS,
  type LoginStarter,
  type SignInProgress,
} from "./sign-in.js";

const LOGIN_URL_TIMEOUT_MS = 30_000;
const LOGIN_CODE_TIMEOUT_MS = 60_000;

const URL_PATTERN = /https:\/\/claude\.(?:ai|com)\/[A-Za-z0-9/._~%-]*oauth\/authorize\?[A-Za-z0-9._~%&=+#-]+/g;
const SUCCESS_LINE = "Login successful";

let loginCommand: readonly string[] | null = null;
let loginEnv: Readonly<Record<string, string>> = {};

export function setClaudeLoginCommand(command: readonly string[] | null, env: Readonly<Record<string, string>> = {}): void {
  loginCommand = command;
  loginEnv = env;
}

let logoutCommand: readonly string[] | null = null;
let statusCommand: readonly string[] | null = null;

const LOGOUT_TIMEOUT_MS = 20_000;
const STATUS_TIMEOUT_MS = 5_000;

export function setClaudeLogoutCommand(command: readonly string[] | null): void {
  logoutCommand = command;
}

export function setClaudeStatusCommand(command: readonly string[] | null): void {
  statusCommand = command;
}

export async function readClaudeAccountIdentity(accountId: string, runEnv: NodeJS.ProcessEnv = process.env): Promise<string | null> {
  const [bin, ...args] = statusCommand ?? [ENGINES.claude.bin, "auth", "status"];
  if (bin === undefined) return null;
  const env = { ...childEnv(runEnv), ...claudeAccountEnv(accountId) };
  const found = await requireEngineCommand({ ...ENGINES.claude, bin }, env).catch(() => null);
  if (found === null) return null;
  const stdout = await new Promise<string | null>((resolve) => {
    const child = spawn(found.path, args, { env: found.env, stdio: ["ignore", "pipe", "ignore"] });
    let out = "";
    let settled = false;
    const finish = (value: string | null): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      finish(null);
    }, STATUS_TIMEOUT_MS);
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      out += chunk;
    });
    child.on("error", () => {
      finish(null);
    });
    child.on("close", (code) => {
      finish(code === 0 ? out : null);
    });
  });
  if (stdout === null) return null;
  try {
    const parsed: unknown = JSON.parse(stdout);
    const email = typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>)["email"] : null;
    if (typeof email !== "string") return null;
    const trimmed = email.trim();
    return trimmed.length >= 3 && trimmed.length <= 200 ? trimmed : null;
  } catch {
    return null;
  }
}

export async function logOutClaudeFolder(folder: string, runEnv: NodeJS.ProcessEnv = process.env): Promise<void> {
  const [bin, ...args] = logoutCommand ?? [ENGINES.claude.bin, "auth", "logout"];
  if (bin === undefined) return;
  const env = { ...childEnv(runEnv), CLAUDE_CONFIG_DIR: folder };
  const found = await requireEngineCommand({ ...ENGINES.claude, bin }, env).catch(() => null);
  if (found === null) return;
  await new Promise<void>((resolve) => {
    const child = spawn(found.path, args, { env: found.env, stdio: ["ignore", "ignore", "ignore"] });
    const timer = setTimeout(() => child.kill("SIGTERM"), LOGOUT_TIMEOUT_MS);
    const done = (): void => {
      clearTimeout(timer);
      resolve();
    };
    child.on("error", done);
    child.on("exit", done);
  });
}

function claudeKey(accountId: string): string {
  return signInKey("claude", accountId);
}

export function loginUrlIn(output: string): string | null {
  const found = cleanOutput(output).match(URL_PATTERN);
  return found?.at(-1) ?? null;
}

function lastLine(output: string): string {
  return lastOutputLine(output, (line) => line.replace(/^Paste code here if prompted >\s*/, ""));
}

function childEnv(base: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(base)) {
    if (typeof value === "string") env[key] = value;
  }
  return { ...env, ...loginEnv, BROWSER: "true" };
}

function claudeStarter(bin: string, args: readonly string[], env: NodeJS.ProcessEnv): LoginStarter {
  return (sink) => {
    const child = spawn(bin, [...args], { env, stdio: ["pipe", "pipe", "pipe"] });
    const read = (chunk: Buffer): void => {
      sink.output(chunk.toString("utf8"));
    };
    child.stdout.on("data", read);
    child.stderr.on("data", read);
    child.stdin.on("error", () => undefined);
    child.on("error", (error: NodeJS.ErrnoException) => {
      sink.exit(null, error.code === "ENOENT");
    });
    child.on("exit", (code) => {
      sink.exit(code, false);
    });
    return {
      write: (data) => {
        child.stdin.write(data);
      },
      kill: () => {
        child.kill("SIGTERM");
      },
    };
  };
}

export async function startClaudeLogin(
  accountId: string,
  runEnv: NodeJS.ProcessEnv = process.env,
  progress: SignInProgress = SILENT_PROGRESS,
): Promise<{ readonly url: string; readonly signIn: string }> {
  progress.emit("preparing");
  try {
    return await openClaudeLogin(accountId, runEnv, progress);
  } catch (error) {
    progress.emit("failed", { reason: error instanceof Error ? error.message : "Claude Code sign-in did not start" });
    throw error;
  }
}

async function openClaudeLogin(accountId: string, runEnv: NodeJS.ProcessEnv, progress: SignInProgress): Promise<{ readonly url: string; readonly signIn: string }> {
  const command = loginCommand ?? [ENGINES.claude.bin, "auth", "login"];
  const [bin, ...args] = command;
  if (bin === undefined) throw new MethodError("unavailable", "no Claude Code command");
  const found = await requireEngineCommand({ ...ENGINES.claude, bin }, { ...childEnv(runEnv), ...claudeAccountEnv(accountId) });
  const session = openSignIn(claudeKey(accountId), claudeStarter(found.path, args, found.env), progress);
  await waitForSignIn(session, () => session.exited || loginUrlIn(session.output) !== null, LOGIN_URL_TIMEOUT_MS);
  const url = loginUrlIn(session.output);
  if (url !== null && !session.exited) {
    progress.emit("waiting-for-code", { url });
    return { url, signIn: progress.id };
  }
  const detail = lastLine(session.output);
  const message = session.missing
    ? "Claude Code is not installed on this device"
    : detail.length > 0
      ? `Claude Code sign-in did not start: ${detail}`
      : "Claude Code sign-in did not start";
  progress.emit("failed", { reason: message });
  releaseSignIn(session);
  throw new MethodError("unavailable", message);
}

export function claudeSignInProgress(accountId: string): SignInProgress | undefined {
  return pendingSignIn(claudeKey(accountId))?.progress;
}

export async function finishClaudeLogin(
  accountId: string,
  code: string,
): Promise<{ readonly outcome: "ok" } | { readonly outcome: "failed"; readonly error: string }> {
  const session = pendingSignIn(claudeKey(accountId));
  if (session === undefined || session.exited) {
    closeSignIn(claudeKey(accountId));
    return { outcome: "failed", error: "no sign-in is open for this account; start again" };
  }
  const trimmed = code.trim();
  if (!/^[A-Za-z0-9_#.~-]{8,1024}$/.test(trimmed)) {
    return { outcome: "failed", error: "that is not a sign-in code" };
  }
  const before = session.output.length;
  session.progress.emit("verifying");
  session.handle.write(`${trimmed}\n`);
  const exited = await waitForSignIn(session, () => session.exited, LOGIN_CODE_TIMEOUT_MS);
  const after = session.output.slice(before);
  const succeeded = exited && (session.exitCode === 0 || after.includes(SUCCESS_LINE));
  const failure = (exited ? lastLine(after) : "Claude Code did not answer in time").split(trimmed).join("[redacted]");
  const error = failure.length > 0 ? failure : "the sign-in failed";
  if (!succeeded) session.progress.emit("failed", { reason: error });
  releaseSignIn(session);
  if (succeeded) return { outcome: "ok" };
  return { outcome: "failed", error };
}

export function cancelClaudeLogin(accountId: string): void {
  closeSignIn(claudeKey(accountId));
}

export function cancelAllClaudeLogins(): void {
  closeSignIns(claudeKey(""));
}
