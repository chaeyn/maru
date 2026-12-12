import { describe, expect, it } from "vitest";
import { UsageError } from "../daemon/errors.js";
import { parseVaultArgs, runLine } from "./vault.js";

describe("maru vault", () => {
  it("prints the status with no arguments and resolves a relative folder for use", () => {
    expect(parseVaultArgs([])).toEqual({ action: "status" });
    expect(parseVaultArgs(["use", "notes", "--init-git"], "/home/test-box")).toEqual({
      action: "use",
      path: "/home/test-box/notes",
      initGit: true,
      bring: false,
    });
    expect(parseVaultArgs(["use", "/vaults/test-box"])).toEqual({ action: "use", path: "/vaults/test-box", initGit: false, bring: false });
    expect(parseVaultArgs(["use", "/vaults/test-box", "--bring"])).toEqual({ action: "use", path: "/vaults/test-box", initGit: false, bring: true });
  });

  it("refuses a missing folder and unknown options", () => {
    expect(() => parseVaultArgs(["use"])).toThrow(UsageError);
    expect(() => parseVaultArgs(["use", "a", "--force"])).toThrow(UsageError);
    expect(() => parseVaultArgs(["open"])).toThrow(UsageError);
  });

  it("prints the last tidy run in one line", () => {
    const run = { kind: "tidy", started: "2026-12-12T03:00:00.000Z", ended: "2026-12-12T03:00:02.000Z", seen: 12, written: 1, proposals: 2, inputTokens: 0, outputTokens: 0 } as const;
    expect(runLine(undefined)).toBe("Tidying has not run yet");
    expect(runLine(run)).toBe("Last tidy run 2026-12-12 03:00 UTC: 12 notes seen, 1 note written, 2 proposals");
    expect(runLine({ ...run, kind: "lint", proposals: 1, error: "disk full" })).toBe("Last lint run 2026-12-12 03:00 UTC: 12 notes seen, 1 note written, 1 proposal; failed: disk full");
  });
});
