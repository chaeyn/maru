import { describe, expect, it } from "vitest";
import { PROTOCOL_VERSION } from "@chaeyn/maru-protocol";
import { SCHEMA_VERSION } from "../db/schema.js";
import { factBlockers, sshFix } from "./target-check.js";
import type { TargetFacts } from "./target.js";

const GIB = 1024 ** 3;

const READY: TargetFacts = {
  platform: "linux",
  node: "24.1.0",
  tmux: "3.2a",
  freeBytes: 10 * GIB,
  protocol: PROTOCOL_VERSION,
  schema: SCHEMA_VERSION,
  sealing: "systemd",
  holds: "nothing",
};

describe("the target section of primary.check", () => {
  it("has no blocker for a ready target", () => {
    expect(factBlockers("test-box", READY, 2 * GIB)).toEqual([]);
  });

  it("names each thing the target lacks", () => {
    const texts = factBlockers(
      "test-box",
      {
        platform: "win32",
        node: "22.3.0",
        tmux: "3.1c",
        freeBytes: GIB,
        protocol: PROTOCOL_VERSION + 1,
        schema: SCHEMA_VERSION - 1,
        sealing: "none",
        holds: "primary",
      },
      3 * GIB,
    ).map((blocker) => blocker.text);
    expect(texts).toEqual([
      "test-box runs win32. The main device must run Linux or macOS.",
      "test-box has Node 22.3.0. Maru needs Node 24 or newer.",
      "test-box needs tmux 3.2 or newer.",
      "test-box has 1.0 GB free. The move needs 3.0 GB.",
      "Maru on test-box is another version. Update it first.",
      "test-box already holds a main device with its own data. Maru never overwrites it.",
    ]);
  });

  it("blocks a target with no tmux and one that runs as a joined device", () => {
    expect(
      factBlockers("test-box", { ...READY, tmux: null, holds: "joined" }, GIB),
    ).toEqual([
      { on: "target", text: "test-box needs tmux 3.2 or newer." },
      {
        on: "target",
        text: "test-box runs as a joined device. Moving to a joined device is not built yet.",
      },
    ]);
  });
});

describe("the fix for an ssh device the target cannot reach", () => {
  it.each([
    [
      "ssh: Could not resolve hostname gpu: Name or service not known",
      "Add the Host gpu entry of ~/.ssh/config on this computer to ~/.ssh/config on test-box.",
    ],
    [
      "Host key verification failed.",
      "Run ssh gpu once on test-box and accept its host key.",
    ],
    [
      "test@gpu: Permission denied (publickey).",
      "On test-box, run ssh-copy-id gpu, or copy the key this computer uses for gpu to test-box.",
    ],
    [
      "ssh: connect to host gpu port 22: Connection timed out",
      "test-box cannot reach gpu on the network. Check its address and firewall from test-box.",
    ],
    ["exit 1", "Run ssh gpu on test-box to see why it fails."],
  ])("answers %s", (reason, fix) => {
    expect(sshFix("test-box", "gpu", reason)).toBe(fix);
  });
});
