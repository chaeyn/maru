import type { McpClient } from "../connectors/connectors.js";
import { callDesktop, isLiveDesktopTool } from "../desktop/call.js";
import { removeDesktop, startDesktop, stopDesktop } from "../desktop/lifecycle.js";
import { startMacDesktop } from "../desktop/mac-lifecycle.js";
import { spawnRunner, type CommandRunner } from "../desktop/runner.js";
import { readSessions, type DesktopContext } from "../desktop/session.js";
import { MethodError } from "../protocol/errors.js";
import type { DeviceRequestHandlers } from "./requests.js";

const IMAGE_PART_CHARS = 699_052;

interface DesktopRequestOptions {
  readonly dataDir: string;
  readonly run?: CommandRunner;
  readonly mcp?: McpClient;
  readonly platform?: NodeJS.Platform;
  readonly now?: () => Date;
}

export function desktopRequestHandlers(options: DesktopRequestOptions): DeviceRequestHandlers {
  const base: DesktopContext = {
    dataDir: options.dataDir,
    now: options.now ?? (() => new Date()),
    run: options.run ?? spawnRunner,
    platform: options.platform ?? process.platform,
    ...(options.mcp === undefined ? {} : { mcp: options.mcp }),
  };
  return {
    "desktop.call": async (params, context) => {
      if (!isLiveDesktopTool(params.name)) throw new MethodError("invalid_params", "a joined device runs only desktop actions");
      const images: string[] = [];
      const ctx: DesktopContext = {
        ...base,
        keepImage: (imageBase64) => {
          images.push(imageBase64);
        },
      };
      await ensureRunning(ctx, params.bot);
      const result = await callDesktop(ctx, { kind: "local" }, {
        bot: params.bot,
        name: params.name,
        ...(params.arguments === undefined ? {} : { arguments: params.arguments }),
      });
      const picture = images.at(-1) ?? "";
      for (let start = 0; start < picture.length; start += IMAGE_PART_CHARS) {
        context.part({ data: picture.slice(start, start + IMAGE_PART_CHARS) });
      }
      return { ok: result.ok, text: result.text, image: picture.length > 0 };
    },
    "desktop.stop": async (params) => {
      const known = (await readSessions(base.dataDir)).some((session) => session.bot === params.bot);
      if (!known) return {};
      if (params.remove) await removeDesktop(base, params.bot);
      else await stopDesktop(base, params.bot);
      return {};
    },
  };
}

async function ensureRunning(ctx: DesktopContext, bot: string): Promise<void> {
  const session = (await readSessions(ctx.dataDir)).find((entry) => entry.bot === bot);
  if (session?.state === "running") return;
  if (ctx.platform === "darwin") await startMacDesktop(ctx, { bot });
  else await startDesktop(ctx, { bot });
}
