import { isBackgroundUsage, type TokenUsage, type TokenUsageRow } from "./model.js";

export const USAGE_PERIOD_DAYS = [1, 7, 30] as const;
export type UsagePeriodDays = (typeof USAGE_PERIOD_DAYS)[number];

export function usagePeriodStart(now: Date, days: number): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1));
}

export function cacheHitRate(row: Pick<TokenUsageRow, "cacheRead" | "cacheInput">): number | null {
  if (row.cacheRead === null || row.cacheInput === 0) return null;
  return Math.min(1, row.cacheRead / row.cacheInput);
}

const CSV_COLUMNS = [
  "since",
  "until",
  "bot_id",
  "bot_name",
  "model",
  "kind",
  "background",
  "calls",
  "input_tokens",
  "output_tokens",
  "cache_read_tokens",
  "cache_write_tokens",
  "cache_hit_rate",
  "cost_usd",
];

export function tokenUsageCsv(usage: TokenUsage): string {
  const lines = usage.rows.map((row) => {
    const hit = cacheHitRate(row);
    return [
      usage.since,
      usage.until,
      row.bot,
      row.botName,
      row.model,
      row.kind,
      isBackgroundUsage(row.kind) ? "yes" : "no",
      String(row.calls),
      String(row.input),
      String(row.output),
      row.cacheRead === null ? null : String(row.cacheRead),
      row.cacheWrite === null ? null : String(row.cacheWrite),
      hit === null ? null : hit.toFixed(4),
      row.costUsd === null ? null : String(Number(row.costUsd.toFixed(6))),
    ]
      .map(csvCell)
      .join(",");
  });
  return `${[CSV_COLUMNS.join(","), ...lines].join("\r\n")}\r\n`;
}

function csvCell(value: string | null): string {
  if (value === null) return "";
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}
