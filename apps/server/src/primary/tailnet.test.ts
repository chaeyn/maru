import { describe, expect, it } from "vitest";
import type { CommandRunner } from "../secrets/command.js";
import {
  appAddress,
  exposureNotes,
  readTailnet,
  type Exposure,
  type Tailnet,
} from "./tailnet.js";

const SERVE_STATUS = {
  TCP: { "8443": { HTTPS: true } },
  Web: {
    "old-box.example.ts.net:8443": {
      Handlers: { "/": { Proxy: "http://127.0.0.1:8787" } },
    },
    "old-box.example.ts.net:443": {
      Handlers: { "/": { Proxy: "http://192.0.2.7:3000" } },
    },
  },
};

function tailscale(outputs: Record<string, unknown>): CommandRunner {
  return (command, args) => {
    const output = outputs[args.join(" ")];
    if (command !== "tailscale" || output === undefined)
      return Promise.reject(new Error(`${command} could not be started`));
    return Promise.resolve({
      status: 0,
      stdout: Buffer.from(JSON.stringify(output)),
      stderr: Buffer.alloc(0),
    });
  };
}

const SOURCE: Tailnet = {
  host: "old-box.example.ts.net",
  serves: [{ host: "old-box.example.ts.net", port: 8443, to: 8787 }],
};

function exposure(target: Tailnet | null, targetPort = 8787): Exposure {
  return {
    source: { name: "old-box", port: 8787, tailnet: SOURCE },
    target: { name: "test-box", port: targetPort, tailnet: target },
  };
}

describe("how apps reach the main device over Tailscale", () => {
  it("reads the host name and each serve that proxies to a loopback port", async () => {
    const run = tailscale({
      "status --json": { Self: { DNSName: "old-box.example.ts.net." } },
      "serve status --json": SERVE_STATUS,
    });
    expect(await readTailnet(run)).toEqual(SOURCE);
  });

  it("reads no tailnet when tailscale is missing, and no serves when none are set", async () => {
    expect(await readTailnet(tailscale({}))).toBeNull();
    expect(
      await readTailnet(
        tailscale({ "status --json": { Self: { DNSName: "test-box.example.ts.net." } } }),
      ),
    ).toEqual({ host: "test-box.example.ts.net", serves: [] });
  });

  it("warns with the exact command when the target does not serve the same port", () => {
    expect(exposureNotes(exposure({ host: "test-box.example.ts.net", serves: [] }, 9000))).toEqual([
      "Apps reach old-box at https://old-box.example.ts.net:8443 through tailscale serve. test-box does not serve it. Run on test-box: tailscale serve --bg --https=8443 http://127.0.0.1:9000",
    ]);
  });

  it("warns when the target has no Tailscale at all", () => {
    expect(exposureNotes(exposure(null))).toEqual([
      "Apps reach old-box at https://old-box.example.ts.net:8443 through tailscale serve. test-box does not run Tailscale, so apps cannot follow. Install Tailscale on test-box, sign in to the same tailnet, then run there: tailscale serve --bg --https=8443 http://127.0.0.1:8787",
    ]);
  });

  it("says nothing when the target serves the same port, or the source serves nothing", () => {
    const ready: Tailnet = {
      host: "test-box.example.ts.net",
      serves: [{ host: "test-box.example.ts.net", port: 8443, to: 8787 }],
    };
    expect(exposureNotes(exposure(ready))).toEqual([]);
    expect(
      exposureNotes({
        source: { name: "old-box", port: 8787, tailnet: null },
        target: { name: "test-box", port: 8787, tailnet: null },
      }),
    ).toEqual([]);
  });

  it("gives apps the target's address on the same port", () => {
    expect(appAddress(exposure({ host: "test-box.example.ts.net", serves: [] }))).toBe(
      "wss://test-box.example.ts.net:8443",
    );
    expect(appAddress(exposure(null))).toBeNull();
    expect(
      appAddress({
        source: {
          name: "old-box",
          port: 8787,
          tailnet: { host: "old-box.example.ts.net", serves: [{ host: "old-box.example.ts.net", port: 443, to: 8787 }] },
        },
        target: { name: "test-box", port: 8787, tailnet: { host: "test-box.example.ts.net", serves: [] } },
      }),
    ).toBe("wss://test-box.example.ts.net");
  });
});
