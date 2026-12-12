import { describe, expect, it } from "vitest";
import { applyTextDiff, CODEX_ALLOW, matchesAllowlist, stableJson, type DiffableText } from "./index.js";

class FakeText implements DiffableText {
  constructor(public value: string) {}
  toString(): string {
    return this.value;
  }
  delete(index: number, length: number): void {
    this.value = this.value.slice(0, index) + this.value.slice(index + length);
  }
  insert(index: number, text: string): void {
    this.value = this.value.slice(0, index) + text + this.value.slice(index);
  }
}

describe("shared helpers", () => {
  it("applies a text diff as one delete and one insert", () => {
    const text = new FakeText("abcdef");
    applyTextDiff(text, "abXYef");
    expect(text.value).toBe("abXYef");
  });

  it("sorts object keys at every depth", () => {
    expect(stableJson({ b: [{ d: 1, c: 2 }], a: null })).toBe('{"a":null,"b":[{"c":2,"d":1}]}');
  });

  it("matches only allowlisted relative paths", () => {
    expect(matchesAllowlist("AGENTS.md", CODEX_ALLOW)).toBe(true);
    expect(matchesAllowlist("skills/.system/x/y.md", CODEX_ALLOW)).toBe(false);
    expect(matchesAllowlist("../AGENTS.md", CODEX_ALLOW)).toBe(false);
  });
});
