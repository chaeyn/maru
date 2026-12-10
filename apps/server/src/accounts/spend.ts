import type { DatabaseSync } from "node:sqlite";
import { int } from "../db/rows.js";

export type AccountSpend = {
  readonly input: number;
  readonly output: number;
  readonly cacheRead: number;
  readonly cacheWrite: number;
  readonly costUsd: number;
  readonly runs: number;
};

export function readSpend(db: DatabaseSync, accountId: string): AccountSpend | null {
  const row = db
    .prepare(
      `SELECT count(*) AS runs,
         sum(input - coalesce(cache_read, 0) - coalesce(cache_write, 0)) AS input,
         sum(output) AS output,
         coalesce(sum(cache_read), 0) AS cache_read,
         coalesce(sum(cache_write), 0) AS cache_write,
         sum(cost_usd) AS cost_usd
       FROM model_usage WHERE account_id = ? AND cost_usd IS NOT NULL`,
    )
    .get(accountId);
  if (row === undefined || int(row, "runs") === 0) return null;
  return {
    input: int(row, "input"),
    output: int(row, "output"),
    cacheRead: int(row, "cache_read"),
    cacheWrite: int(row, "cache_write"),
    costUsd: Number(row["cost_usd"]),
    runs: int(row, "runs"),
  };
}

export function costDelta(previous: number | null, reported: number): number {
  if (previous === null) return reported;
  return reported > previous ? reported - previous : 0;
}
