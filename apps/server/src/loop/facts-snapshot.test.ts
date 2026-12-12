import { afterEach, describe, expect, it } from "vitest";
import { writeMemoryText } from "../bots/files.js";
import { removeTempDirs } from "../db/temp-database.test-util.js";
import { BOT, openWorld, writeFacts, type World } from "../memory/world.test-util.js";
import { composeSystem } from "./context.js";
import { sessionSources } from "./facts-snapshot.js";

afterEach(removeTempDirs);

function system(world: World): string {
  return composeSystem(sessionSources(world.db, world.dataDir, BOT, world.main));
}

describe("sessionSources", () => {
  it("keeps the Facts section of one session the same after the file changes", async () => {
    const world = await openWorld();
    writeFacts(world, "Uses tea (as of 2026-11-01)\n");
    const first = system(world);
    expect(first).toContain("Uses tea");
    writeFacts(world, "Uses tea (as of 2026-11-01)\nLikes hiking (as of 2026-12-01)\n");
    expect(system(world)).toBe(first);
    expect(system(world)).not.toContain("hiking");
  });

  it("shows the new file after compaction moves the session on", async () => {
    const world = await openWorld();
    writeFacts(world, "Uses tea (as of 2026-11-01)\n");
    system(world);
    writeFacts(world, "Uses tea (as of 2026-11-01)\nLikes hiking (as of 2026-12-01)\n");
    world.db.prepare("UPDATE conversations SET summarized_through_seq = 4 WHERE id = ?").run(world.main);
    expect(system(world)).toContain("Likes hiking");
  });

  it("keeps a separate snapshot for each conversation", async () => {
    const world = await openWorld();
    writeFacts(world, "Uses tea (as of 2026-11-01)\n");
    system(world);
    writeFacts(world, "Uses coffee (as of 2026-12-01)\n");
    const other = composeSystem(sessionSources(world.db, world.dataDir, BOT, "another-conversation"));
    expect(other).toContain("Uses coffee");
  });

  it("adds the over-cap line, never cuts the file, and keeps the line for the whole session", async () => {
    const world = await openWorld();
    const lines = Array.from({ length: 400 }, (_, index) => `Fact number ${String(index).padStart(3, "0")} of the long list (as of 2026-11-01)`);
    const text = `${lines.join("\n")}\n`;
    expect(text.length).toBeGreaterThan(12_000);
    expect(writeMemoryText(world.dataDir, BOT, "facts.md", text)).toBe(true);
    const first = system(world);
    expect(first).toContain("facts.md is over its cap; consolidate it.");
    writeFacts(world, "Short (as of 2026-12-01)\n");
    expect(system(world)).toBe(first);
  });
});
