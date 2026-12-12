import { isAbsolute, relative, resolve } from "node:path";
import { containerName, volumeName } from "./names.js";

const DESKTOP_IMAGE = "maru-desktop:local";
const MEMORY_BYTES = 2_147_483_648;
const DESKTOP_CPUS = "2";
const DESKTOP_PIDS = "512";
export const IDLE_DEFAULT_MINUTES = 30;
export const VIEW_CONTAINER_PORT = "6080";
const TOOL_HELPER = "/opt/maru/desktop-call";

type DesktopNetwork = "open" | "restricted";

export function runArgs(input: {
  readonly botId: string;
  readonly shareHost: string;
  readonly network: DesktopNetwork;
}): string[] {
  const network = input.network === "restricted" ? "none" : "bridge";
  return [
    "run",
    "-d",
    "--name",
    containerName(input.botId),
    "--memory",
    String(MEMORY_BYTES),
    "--cpus",
    DESKTOP_CPUS,
    "--pids-limit",
    DESKTOP_PIDS,
    "--security-opt",
    "no-new-privileges:true",
    "--tmpfs",
    "/tmp",
    "--network",
    network,
    "-v",
    `${volumeName(input.botId)}:/home/desktop`,
    "-v",
    `${input.shareHost}:/home/desktop/share`,
    "-p",
    `127.0.0.1:0:${VIEW_CONTAINER_PORT}`,
    DESKTOP_IMAGE,
  ];
}

export function execPlan(
  container: string,
  name: string,
  args: Record<string, unknown>,
): { readonly args: readonly string[]; readonly stdin: string } {
  return {
    args: ["exec", "-i", container, TOOL_HELPER],
    stdin: JSON.stringify({ name, arguments: args }),
  };
}

export function hostPathInside(root: string, requested: string): string | null {
  if (requested.length === 0 || requested.includes("\n") || requested.includes("\0")) return null;
  const resolved = resolve(root, requested);
  const rel = relative(root, resolved);
  if (rel.startsWith("..") || isAbsolute(rel)) return null;
  return resolved;
}

export function containerPath(requested: string): string | null {
  if (requested.includes("\n") || requested.includes("\0") || requested.includes("..")) return null;
  if (!requested.startsWith("/home/desktop/")) return null;
  if (requested.includes("//")) return null;
  return requested;
}

export function parsePublishedPort(stdout: string): number | null {
  const match = /127\.0\.0\.1:(\d+)/.exec(stdout);
  const digits = match?.[1];
  if (digits === undefined) return null;
  const port = Number(digits);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  return port;
}

export function argvStaysContained(args: readonly string[]): boolean {
  if (args.includes("--privileged")) return false;
  if (args.includes("--user")) return false;
  const joined = args.join(" ");
  if (joined.includes("docker.sock")) return false;
  let mounts = 0;
  let publish = 0;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "-v" || arg === "--volume") mounts += 1;
    if (arg === "-p" || arg === "--publish") {
      publish += 1;
      const value = args[index + 1];
      if (value === undefined || !value.startsWith("127.0.0.1:")) return false;
    }
  }
  return mounts === 2 && publish === 1;
}
