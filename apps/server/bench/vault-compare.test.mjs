import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { migrate, openDatabase } from "../src/db/database.ts";
import { callVaultTool } from "../src/vault/tools.ts";
import { Vault } from "../src/vault/vault.ts";
import { removeTempDirs, tempDatabaseFile } from "../src/db/temp-database.test-util.ts";
import { compare, parseQuestions, report, run } from "../../../scripts/vault-compare.mjs";

afterAll(removeTempDirs);

const here = path.dirname(fileURLToPath(import.meta.url));
const set = path.join(here, "vault-compare");
const questionsFile = path.join(set, "questions.json");

async function openSource(folder) {
  const db = openDatabase(tempDatabaseFile());
  migrate(db);
  const vault = await Vault.open({ root: folder, db, git: null });
  const context = { author: "Maru", bot: null, canWrite: false, now: () => new Date(), refusal: () => null };
  return {
    search: async (query) => (await callVaultTool(vault, "search_documents", { query, limit: 5 }, context)).documents.map((hit) => hit.path),
    close: async () => {
      await vault.close();
      db.close();
    },
  };
}

describe("the synthetic comparison set", () => {
  it("holds 30 questions in English and Korean that point at notes in the set", () => {
    const questions = parseQuestions(readFileSync(questionsFile, "utf8"));
    expect(questions).toHaveLength(30);
    expect(questions.filter((q) => /\p{Script=Hangul}/u.test(q.question))).toHaveLength(15);
    const notes = new Set(readdirSync(path.join(set, "notes")));
    for (const q of questions) for (const p of q.expected) expect(notes.has(p), p).toBe(true);
  });

  it("finds every expected note in the top 5 hits of search_documents", async () => {
    const result = await run([questionsFile, "--vault", path.join(set, "notes")], openSource);
    expect(result.output).toContain("30 of 30 questions");
    expect(result.code).toBe(0);
  });

  it("fails and names the missing path when a search misses", async () => {
    const rows = await compare([{ question: "q", expected: ["A.md", "B.md"] }], async () => ["A.md", "C.md"]);
    expect(rows[0]).toMatchObject({ found: ["A.md"], missing: ["B.md"] });
    expect(report(rows)).toContain("MISS 1/2 q (missing: B.md)");
    const result = await run([questionsFile, "--vault", path.join(set, "notes")], async () => ({ search: async () => [], close: async () => undefined }));
    expect(result.code).toBe(1);
  });

  it("only looks at the first five hits", async () => {
    const rows = await compare([{ question: "q", expected: ["F.md"] }], async () => ["A.md", "B.md", "C.md", "D.md", "E.md", "F.md"]);
    expect(rows[0]?.missing).toEqual(["F.md"]);
  });

  it("refuses a malformed file and wrong arguments", async () => {
    expect(() => parseQuestions("nope")).toThrow("not JSON");
    expect(() => parseQuestions('{"questions":[{"question":"q","expected":[]}]}')).toThrow("question 1");
    expect((await run([questionsFile])).code).toBe(2);
  });
});
