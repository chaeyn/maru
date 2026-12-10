import { describe, expect, it } from "vitest";
import { METHODS } from "./methods.js";
import { PRECHECK_MAX } from "./model.js";
import { parse } from "./schema.js";
import { cacheHitRate, usagePeriodStart } from "./usage-tokens.js";

describe("token usage periods and cache hits", () => {
  it("starts a period at local midnight, the given number of days back including today", () => {
    const now = new Date(2026, 2, 3, 21, 15);
    expect(usagePeriodStart(now, 1)).toEqual(new Date(2026, 2, 3));
    expect(usagePeriodStart(now, 7)).toEqual(new Date(2026, 1, 25));
    expect(usagePeriodStart(now, 30)).toEqual(new Date(2026, 1, 2));
  });

  it("reads the hit only from calls that reported cache counts", () => {
    expect(cacheHitRate({ cacheRead: 900, cacheInput: 1_000 })).toBe(0.9);
    expect(cacheHitRate({ cacheRead: 0, cacheInput: 1_000 })).toBe(0);
    expect(cacheHitRate({ cacheRead: null, cacheInput: 0 })).toBeNull();
    expect(cacheHitRate({ cacheRead: 0, cacheInput: 0 })).toBeNull();
  });
});

describe("skipped calls and the routine pre-check", () => {
  it("accepts a skipped list on the usage result and parses one without it", () => {
    const base = { since: "2026-03-10T00:00:00.000Z", until: "2026-03-10T18:00:00.000Z", rows: [] };
    const skipped = [{ bot: "bot-a", botName: "Ada", kind: "check-in", calls: 2 }];
    expect(parse(METHODS["usage.tokens"].result, { ...base, skipped }).ok).toBe(true);
    expect(parse(METHODS["usage.tokens"].result, base).ok).toBe(true);
    expect(parse(METHODS["usage.tokens"].result, { ...base, skipped: [{ ...skipped[0], kind: "chat" }] }).ok).toBe(false);
  });

  it("takes a pre-check command or null on create and update, within the limit", () => {
    const create = { id: "r1", bot: "bot-a", name: "Mail", prompt: "p", schedule: { kind: "every", minutes: 15 } };
    expect(parse(METHODS["routine.create"].params, { ...create, precheck: "test -s inbox" }).ok).toBe(true);
    expect(parse(METHODS["routine.create"].params, { ...create, precheck: "" }).ok).toBe(false);
    expect(parse(METHODS["routine.create"].params, { ...create, precheck: "x".repeat(PRECHECK_MAX + 1) }).ok).toBe(false);
    expect(parse(METHODS["routine.update"].params, { id: "r1", key: "k", precheck: null }).ok).toBe(true);
  });
});
