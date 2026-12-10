import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { callMethod } from "../cli/client.js";
import { run } from "../cli/run.js";
import { startDaemon, type RunningDaemon } from "../daemon/serve.js";
import type { DaemonStatus, JoinState } from "../daemon/status.js";
import { removeTempHomes, tempHome } from "../daemon/temp-home.test-util.js";
import { eventsAfter } from "../db/database.js";
import type { Services } from "../protocol/dispatch.js";
import { newKey, pairOver, TestClient } from "../protocol/test-client.test-util.js";
import { systemPath } from "../test/system-path.test-util.js";

const quiet = () => undefined;
const running: RunningDaemon[] = [];
const boxes: string[] = [];
const clients: TestClient[] = [];

const CLAUDE_SCRIPT = '#!/bin/sh\ncase "$1" in --version) echo "dummy-claude 2.0.0";; auth) exit 0;; esac\n';
const CODEX_SCRIPT = '#!/bin/sh\ncase "$1" in --version) echo "dummy-codex 0.9.0";; login) exit 1;; esac\n';

afterEach(async () => {
  for (const client of clients.splice(0)) client.close();
  for (const daemon of running.splice(0).reverse()) await daemon.close();
  for (const box of boxes.splice(0)) rmSync(box, { recursive: true, force: true });
  removeTempHomes();
});

type Joined = RunningDaemon & { status(): DaemonStatus };

describe("a joined device reports its agents", () => {
  it("keeps each device's CLIs apart and reports again on reconnect", async () => {
    const primaryHome = tempHome();
    const joinedHome = tempHome();
    let services: Services | undefined;
    const primary = await startDaemon({
      dataDir: primaryHome.dataDir,
      home: primaryHome.home,
      port: 0,
      platform: "linux",
      env: {},
      stderr: quiet,
      runEnv: { PATH: binPath({ claude: CLAUDE_SCRIPT }) },
      ready: (live) => {
        services = live;
      },
    });
    running.push(primary);
    const url = `http://127.0.0.1:${String(primary.port)}`;
    const joinedPath = binPath({ codex: CODEX_SCRIPT });
    const joinedEnv: NodeJS.ProcessEnv = { PATH: joinedPath };
    const joined = await startJoined(joinedHome, url, joinedEnv, await joinCode(primary, "joined"));
    await until(() => linkState(joined) === "connected", "connected");
    const device = joined.status().join?.device ?? "";
    const own = primaryDevice(await callMethod(primary.socketPath, "device.list", {}));

    await until(async () => (await agentsOf(primary)).some((agent) => agent.device === device && agent.name === "codex"), "the joined report");
    const listed = await agentsOf(primary);
    expect(listed.filter((agent) => agent.name === "claude").map((agent) => agent.device)).toEqual([own]);
    expect(listed.filter((agent) => agent.name === "codex").map((agent) => agent.device)).toEqual([device]);
    expect(listed.find((agent) => agent.device === device && agent.name === "codex")).toMatchObject({
      version: "dummy-codex 0.9.0",
      signedIn: false,
      connected: true,
    });

    expect(await callMethod(primary.socketPath, "agent.disconnect", { device, name: "codex", key: randomUUID() })).toMatchObject({
      device,
      name: "codex",
      connected: false,
    });
    const afterDisconnect = await agentsOf(primary);
    expect(afterDisconnect.find((agent) => agent.device === device && agent.name === "codex")).toMatchObject({ connected: false });
    expect(afterDisconnect.some((agent) => agent.device === own && agent.name === "codex")).toBe(false);

    if (services === undefined) throw new Error("no services");
    const live = services;
    const eventsBefore = agentEvents(live);
    const checkedBefore = afterDisconnect.find((agent) => agent.device === device)?.checkedAt ?? "";

    const report = await run(["agent", "report"], {
      env: { MARU_HOME: joinedHome.dataDir, PATH: joinedPath },
      home: joinedHome.home,
    });
    expect(report.exitCode).toBe(0);
    expect(report.stdout).toBe("codex  dummy-codex 0.9.0  signed out\n");
    expect(agentEvents(live)).toBe(eventsBefore);
    expect((await agentsOf(primary)).find((agent) => agent.device === device && agent.name === "codex")).toMatchObject({ connected: false });

    await stop(joined);
    const again = await startJoined(joinedHome, url, joinedEnv);
    await until(() => linkState(again) === "connected", "reconnected");
    await until(async () => {
      const row = (await agentsOf(primary)).find((agent) => agent.device === device && agent.name === "codex");
      return row !== undefined && row.checkedAt !== checkedBefore;
    }, "the second report");
    expect(agentEvents(live)).toBe(eventsBefore);
    expect((await agentsOf(primary)).find((agent) => agent.device === device && agent.name === "codex")).toMatchObject({ connected: false });

    expect(await callMethod(primary.socketPath, "agent.connect", { device, name: "codex", key: randomUUID() })).toMatchObject({
      device,
      name: "codex",
      connected: true,
    });

    const slow = { name: "claude", version: "dummy-claude 2.0.0", signedIn: true };
    await callMethod(again.socketPath, "agent.report", { agents: [slow], unread: ["codex"] });
    expect((await agentsOf(primary)).filter((agent) => agent.device === device).map((agent) => [agent.name, agent.version])).toEqual([
      ["claude", "dummy-claude 2.0.0"],
      ["codex", "dummy-codex 0.9.0"],
    ]);

    await expect(callMethod(primary.socketPath, "agent.report", { agents: [] })).rejects.toMatchObject({ code: "forbidden" });
    const key = newKey();
    const paired = await pairOver(primary.port, await joinCode(primary, "client"), key);
    const body = (await paired.json()) as { device: string };
    const client = await TestClient.connect(primary.port);
    clients.push(client);
    expect(await client.hello(body.device, key, null)).toMatchObject({ ok: true });
    const refused = await client.call("agent.report", { agents: [{ name: "claude", version: "2.0.0", signedIn: true }] });
    expect(refused).toMatchObject({ ok: false, error: { code: "forbidden" } });
    expect((await agentsOf(primary)).some((agent) => agent.device === body.device)).toBe(false);
  }, 60_000);
});

function binPath(scripts: Readonly<Record<string, string>>): string {
  const box = mkdtempSync(join(tmpdir(), "test-box-"));
  boxes.push(box);
  const bin = join(box, "bin");
  mkdirSync(bin, { recursive: true });
  for (const [name, body] of Object.entries(scripts)) writeFileSync(join(bin, name), body, { mode: 0o755 });
  return `${bin}${delimiter}${systemPath()}`;
}

async function joinCode(primary: RunningDaemon, kind: "joined" | "client"): Promise<string> {
  const issued = await callMethod(primary.socketPath, "device.add", { name: "test-box", kind, key: randomUUID() });
  if (issued.kind === "ssh") throw new Error("expected a pairing code");
  return issued.code;
}

async function startJoined(
  home: { readonly home: string; readonly dataDir: string },
  primary: string,
  runEnv: NodeJS.ProcessEnv,
  code?: string,
): Promise<Joined> {
  const daemon = await startDaemon({
    dataDir: home.dataDir,
    home: home.home,
    port: 0,
    join: primary,
    retryMs: 20,
    stderr: quiet,
    runEnv,
    ...(code === undefined ? {} : { code }),
  });
  running.push(daemon);
  if (!("status" in daemon)) throw new Error("not a joined daemon");
  return daemon as Joined;
}

async function stop(daemon: RunningDaemon): Promise<void> {
  running.splice(running.indexOf(daemon), 1);
  await daemon.close();
}

async function until(check: () => boolean | Promise<boolean>, what: string, timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

function linkState(daemon: Joined): JoinState | undefined {
  return daemon.status().join?.state;
}

function agentsOf(daemon: RunningDaemon) {
  return callMethod(daemon.socketPath, "agent.list", {}).then((listed) => listed.agents);
}

function primaryDevice(listed: { readonly devices: readonly { readonly id: string; readonly kind: string }[] }): string {
  const device = listed.devices.find((item) => item.kind === "primary");
  if (device === undefined) throw new Error("missing primary");
  return device.id;
}

function agentEvents(services: Services): number {
  return eventsAfter(services.db, 0).filter((event) => event.type === "agent").length;
}
