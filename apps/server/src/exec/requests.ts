import type { DeviceRequestHandlers } from "../join/requests.js";
import { localHost, type ExecHost } from "./host.js";
import { pipedHere } from "./piped-local.js";
import { execInteractive, execOnce } from "./run.js";

interface ExecRequestDeps {
  readonly runEnv: NodeJS.ProcessEnv;
  readonly host?: () => Promise<ExecHost>;
}

export function execRequestHandlers(deps: ExecRequestDeps): DeviceRequestHandlers {
  const host = deps.host ?? (() => localHost(deps.runEnv));
  return {
    "device.exec": async (params, context) => {
      const request = {
        exec: params.exec,
        command: params.command,
        cwd: params.cwd,
        timeoutMs: params.timeoutMs,
        stdinFrom: params.stdinFrom ?? null,
        signal: context.signal,
      };
      if (params.stdinFrom !== undefined) return pipedHere(deps.runEnv, request);
      if (!params.interactive) return execOnce(await host(), request);
      return execInteractive(await host(), request, {
        onTarget: (tmux) => {
          context.part({ tmux });
        },
      });
    },
  };
}
