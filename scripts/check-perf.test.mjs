import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { regressions } from "./check-perf.mjs";

const baseline = { startupJsKb: { value: 1000, marginPct: 5 } };

test("a number inside the margin passes", () => {
  assert.deepEqual(regressions(baseline, { startupJsKb: 1050 }), []);
  assert.deepEqual(regressions(baseline, { startupJsKb: 900 }), []);
});

test("a number past the margin fails with the limit", () => {
  assert.deepEqual(regressions(baseline, { startupJsKb: 1050.1 }), [
    { name: "startupJsKb", value: 1000, limit: 1050, now: 1050.1 },
  ]);
});

test("a baseline with no measurement fails", () => {
  assert.equal(regressions(baseline, {})[0].now, null);
});

test("the committed baselines are well formed", () => {
  const file = new URL("../perf/baselines.json", import.meta.url);
  const { bundle } = JSON.parse(readFileSync(file, "utf8"));
  assert.ok(bundle.startupJsKb.value > 0);
  assert.ok(bundle.startupJsKb.marginPct > 0);
});
