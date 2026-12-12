import { describe, expect, it } from "vitest";
import { FACTS_CAP, fitBudget, noteWithUnread, PROFILE_SOFT_CAP, TURN_BUDGET_CHARS } from "./budget.js";

describe("fitBudget", () => {
  it("drops oldest decisions, then the brief, then the oldest facts", () => {
    const fitted = fitBudget({
      instructions: "i".repeat(3000),
      profile: "p".repeat(5000),
      facts: "f".repeat(15000),
      brief: "b".repeat(3000),
      decisions: "aa\nbb\ncc\ndd",
      commands: "c".repeat(2000),
    });
    expect(fitted.decisions).toBe("");
    expect(fitted.brief).toBe("");
    expect(fitted.facts).toBe("f".repeat(9400));
    expect(fitted.profile).toBe("p".repeat(5000));
    expect(fitted.commands).toBe("c".repeat(2000));
    expect(fitted.instructions).toBe("i".repeat(3000));
    expect(fitted.note).toBe(
      "[cut] decisions: dropped 4 oldest lines; brief: removed; facts: kept 9400 of 15000 characters\nfacts.md is over its cap; consolidate it.",
    );
  });

  it("drops one oldest decisions line and keeps the brief when that is enough", () => {
    const fitted = fitBudget({
      instructions: "i".repeat(15_000),
      profile: "",
      facts: "",
      brief: "b".repeat(1000),
      decisions: `${"d".repeat(6000)}\nnewer line`,
      commands: "",
    });
    expect(fitted.decisions).toBe("newer line");
    expect(fitted.brief).toBe("b".repeat(1000));
    expect(fitted.instructions).toBe("i".repeat(15_000));
    expect(fitted.note).toBe("[cut] decisions: dropped 1 oldest line");
  });

  it("warns on a soft cap without cutting while the total fits", () => {
    const fitted = fitBudget({
      instructions: "i",
      profile: "p".repeat(PROFILE_SOFT_CAP + 1),
      facts: "f",
      brief: "",
      decisions: "",
      commands: "c",
    });
    expect(fitted.profile.length).toBe(PROFILE_SOFT_CAP + 1);
    expect(fitted.note).toBe(
      `[budget] profile is ${String(PROFILE_SOFT_CAP + 1)} characters, over the ${String(PROFILE_SOFT_CAP)} character soft cap`,
    );
  });

  it("warns at 80 percent when nothing was cut", () => {
    const fitted = fitBudget({
      instructions: "i".repeat(TURN_BUDGET_CHARS * 0.8),
      profile: "",
      facts: "",
      brief: "",
      decisions: "",
      commands: "",
    });
    expect(fitted.instructions.length).toBe(16_000);
    expect(fitted.note).toBe("[budget] memory is at 80% of the 20000 character budget");
  });

  it("names the profile cap and the percentage, and adds the facts line, when nothing was cut", () => {
    const fitted = fitBudget({
      instructions: "",
      profile: "p".repeat(5000),
      facts: "f".repeat(FACTS_CAP + 1000),
      brief: "",
      decisions: "",
      commands: "",
    });
    expect(fitted.facts.length).toBe(13_000);
    expect(fitted.note).toBe(
      "[budget] profile is 5000 characters, over the 4000 character soft cap; memory is at 90% of the 20000 character budget\nfacts.md is over its cap; consolidate it.",
    );
  });

  it("adds no facts line at exactly the cap", () => {
    const fitted = fitBudget({ instructions: "", profile: "", facts: "f".repeat(FACTS_CAP), brief: "", decisions: "", commands: "" });
    expect(fitted.note).toBe("");
  });

  it("says the true length is unknown when the read stopped early", () => {
    const note = noteWithUnread("[cut] facts: kept 9400 of 15000 characters", [{ kind: "facts", kept: 10000 }]);
    expect(note).toBe("[cut] facts: kept 9400 of more than 15000 characters");
    expect(noteWithUnread("", [{ kind: "facts", kept: 20 }])).toBe("[cut] facts: kept 20 of more than 20 characters");
  });
});
