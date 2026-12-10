#!/usr/bin/env node
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bundleSizes } from "./bench-desktop.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const baselinesFile = path.join(root, "perf", "baselines.json");

/**
 * @param {Record<string, { value: number, marginPct: number }>} baseline
 * @param {Record<string, number>} measured
 */
export function regressions(baseline, measured) {
  const found = [];
  for (const [name, { value, marginPct }] of Object.entries(baseline)) {
    const now = measured[name];
    if (typeof now !== "number" || !Number.isFinite(now)) {
      found.push({ name, value, limit: value, now: null });
      continue;
    }
    const limit = value * (1 + marginPct / 100);
    if (now > limit) found.push({ name, value, limit, now });
  }
  return found;
}

function main() {
  const baselines = JSON.parse(readFileSync(baselinesFile, "utf8"));
  const failures = regressions(baselines.bundle, bundleSizes());
  if (failures.length === 0) {
    console.log("perf baselines hold");
    return;
  }
  for (const { name, value, limit, now } of failures)
    console.error(
      now === null
        ? `${name}: not measured`
        : `${name}: ${now} is over the limit ${limit.toFixed(1)} (baseline ${value}). Shrink the bundle, or raise the baseline in perf/baselines.json and say why in the PR.`,
    );
  process.exit(1);
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
