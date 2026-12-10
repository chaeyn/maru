import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { gapLabel, gapTable, renderGapTable, report } from "./cache-gaps.mjs";

const MIN = 60_000;
const row = (conversation, minute, input, read, write, kind = "chat") => ({ conversation, kind, model: "m", wire: "agent", input, read, write, at: minute * MIN });

describe("cache gap table", () => {
  it("puts a gap on the edge into the longer bucket", () => {
    expect(gapLabel(0.5)).toBe("< 1 min");
    expect(gapLabel(5)).toBe("5-15 min");
    expect(gapLabel(60)).toBe("60+ min");
  });

  it("measures each request against the previous one of its own conversation", () => {
    const table = gapTable([
      row("a", 0, 1000, 0, 1000),
      row("a", 3, 1100, 1000, 100),
      row("a", 20, 1200, 0, 1200),
      row("b", 1, 500, 0, 500),
      row("b", 90, 600, 500, 100),
    ]);
    expect(table.first).toMatchObject({ n: 2, input: 1500 });
    expect(table.buckets.get("1-5 min")).toMatchObject({ n: 1, read: 1000, write: 100, cold: 0 });
    expect(table.buckets.get("15-60 min")).toMatchObject({ n: 1, read: 0, cold: 1 });
    expect(table.buckets.get("60+ min")).toMatchObject({ n: 1, read: 500 });
    expect(renderGapTable("t", table)).toContain("| 1-5 min | 1 | 90.9% | 9.1% | 0 |");
  });

  it("reads turn_usage when model_usage does not exist and skips rows with no cache count", () => {
    const db = new DatabaseSync(":memory:");
    db.exec(`CREATE TABLE turns (id TEXT, conversation_id TEXT, trigger TEXT);
      CREATE TABLE turn_usage (turn_id TEXT, model TEXT, wire TEXT, input INT, cache_read INT, cache_write INT, created_at TEXT);
      INSERT INTO turns VALUES ('t1','c1','user'), ('t2','c1','routine'), ('t3','c1','user');
      INSERT INTO turn_usage VALUES ('t1','m','agent',1000,0,1000,'2026-12-01T10:00:00.000Z'),
        ('t2','m','agent',1000,900,100,'2026-12-01T10:02:00.000Z'),
        ('t3','m','chat-completions',1000,NULL,NULL,'2026-12-01T10:03:00.000Z');`);
    const text = report(db, "agent");
    expect(text).toContain("Source table `turn_usage`, 2 rows");
    expect(text).toContain("Kind `routine` (1 rows)");
  });
});
