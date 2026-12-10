import { describe, expect, it } from "vitest";
import { detectAgents } from "../agents/detect.js";
import type { Runner } from "../engines/worker.js";
import { desktopEngines } from "./mac-detect.js";

const ABSENT: Runner = (engine) => Promise.resolve({ code: null, stdout: "", checked: [engine.bin] });

describe("desktop CLI detection", () => {
  it("reports installed CLIs and ignores a missing one", async () => {
    const installed: Runner = (engine, args) => {
      if (engine.bin === "cua-driver") return Promise.resolve({ code: 0, stdout: "cua-driver 0.62.1\n" });
      if (engine.bin === "aside") return Promise.resolve({ code: 0, stdout: "aside 1.2.3\n" });
      return ABSENT(engine, args);
    };
    expect(await detectAgents(installed, "darwin")).toEqual({
      agents: [
        { name: "cua-driver", version: "cua-driver 0.62.1", signedIn: null },
        { name: "aside", version: "aside 1.2.3", signedIn: null },
      ],
      unread: [],
    });
    expect(await detectAgents(ABSENT, "darwin")).toEqual({ agents: [], unread: [] });
  });

  it("keeps a found CLI when the other one is missing", async () => {
    const run: Runner = (engine, args) => {
      if (engine.bin === "cua-driver") return Promise.resolve({ code: 0, stdout: "cua-driver 0.62.1\n" });
      if (engine.bin === "aside") return Promise.resolve({ code: 1, stdout: "" });
      return ABSENT(engine, args);
    };
    expect(await detectAgents(run, "darwin")).toEqual({ agents: [{ name: "cua-driver", version: "cua-driver 0.62.1", signedIn: null }], unread: [] });
  });

  it("reads the version of the cua-driver bundled with Maru before one on the path", async () => {
    const bundled = "/Applications/Maru.app/Contents/Resources/cua-driver/cua-driver";
    const bins = async (source: () => Promise<{ kind: "bundled"; path: string } | { kind: "installed" }>) =>
      (await desktopEngines("darwin", source)).map((engine) => engine.bin);
    expect(await bins(() => Promise.resolve({ kind: "bundled", path: bundled }))).toEqual([bundled, "aside"]);
    expect(await bins(() => Promise.resolve({ kind: "installed" }))).toEqual(["cua-driver", "aside"]);
  });

  it("does not report cua-driver on a device that is not a Mac", async () => {
    const run: Runner = (engine, args) => {
      if (engine.bin === "cua-driver") return Promise.resolve({ code: 0, stdout: "cua-driver 0.62.1\n" });
      return ABSENT(engine, args);
    };
    expect(await detectAgents(run, "linux")).toEqual({ agents: [], unread: [] });
  });
});
