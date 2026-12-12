import { execFile } from "node:child_process";
import { isAbsolute } from "node:path";

export type PathCapture = (env: NodeJS.ProcessEnv) => Promise<string | undefined>;

const CAPTURE_TIMEOUT_MS = 5_000;
export const SYSTEM_PATH = "/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin";

const FALLBACK_SHELL = "/bin/sh";

export async function servicePath(env: NodeJS.ProcessEnv, capture: PathCapture = loginShellPath): Promise<string> {
  const captured = cleanPath(await capture(env).catch(() => undefined));
  if (captured !== undefined) return captured;
  return cleanPath(env["PATH"]) ?? SYSTEM_PATH;
}

export function loginShellPath(env: NodeJS.ProcessEnv): Promise<string | undefined> {
  const shell = env["SHELL"];
  const program = shell !== undefined && isAbsolute(shell) ? shell : FALLBACK_SHELL;
  return new Promise((resolve) => {
    try {
      execFile(
        program,
        ["-lc", 'printf %s "$PATH"'],
        { env, timeout: CAPTURE_TIMEOUT_MS, killSignal: "SIGKILL" },
        (error, stdout) => {
          resolve(error === null ? lastLine(stdout) : undefined);
        },
      );
    } catch {
      resolve(undefined);
    }
  });
}

function lastLine(text: string): string | undefined {
  return text.split(/\r?\n/).filter((line) => line.trim().length > 0).at(-1);
}

function cleanPath(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (trimmed === undefined || trimmed.length === 0) return undefined;
  if (!trimmed.split(":").some((dir) => isAbsolute(dir))) return undefined;
  return trimmed;
}
