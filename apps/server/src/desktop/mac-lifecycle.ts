import { IDLE_DEFAULT_MINUTES } from "./plan.js";
import { safeBotToken } from "./names.js";
import {
  freshToken,
  publicSession,
  readSessions,
  withSessions,
  writeSessions,
  type DesktopContext,
  type DesktopRecord,
  type PublicDesktop,
} from "./session.js";
import type { StartInput } from "./lifecycle.js";

function macContainerLabel(botId: string): string {
  return `mac-desktop-${safeBotToken(botId)}`;
}

export async function startMacDesktop(ctx: DesktopContext, input: StartInput): Promise<PublicDesktop> {
  return withSessions(async () => {
    const sessions = await readSessions(ctx.dataDir);
    const index = sessions.findIndex((session) => session.bot === input.bot);
    const existing = index >= 0 ? sessions[index] : undefined;
    const network = input.network ?? existing?.network ?? "open";
    const idleMinutes = input.idleMinutes ?? existing?.idleMinutes ?? IDLE_DEFAULT_MINUTES;
    const device = input.device === undefined ? (existing?.device ?? null) : input.device;
    const now = ctx.now().toISOString();
    if (existing?.state === "running" && existing.backend === "mac") {
      const record: DesktopRecord = { ...existing, network, idleMinutes, device, lastUsedAt: now };
      return store(ctx, sessions, index, record);
    }
    const record: DesktopRecord = {
      bot: input.bot,
      device,
      state: "running",
      container: macContainerLabel(input.bot),
      backend: "mac",
      takenOver: false,
      network,
      idleMinutes,
      startedAt: existing?.backend === "mac" ? existing.startedAt : now,
      lastUsedAt: now,
      viewHost: "127.0.0.1",
      viewPort: 0,
      viewToken: freshToken(),
      fallback: existing?.backend === "mac" ? existing.fallback : {},
      records: existing?.backend === "mac" ? existing.records : [],
    };
    return store(ctx, sessions, index, record);
  });
}

async function store(
  ctx: DesktopContext,
  sessions: readonly DesktopRecord[],
  index: number,
  record: DesktopRecord,
): Promise<PublicDesktop> {
  const next = sessions.slice();
  if (index >= 0) next[index] = record;
  else next.push(record);
  await writeSessions(ctx.dataDir, next);
  return publicSession(record);
}
