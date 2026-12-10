import { describe, expect, it } from "vitest";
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
