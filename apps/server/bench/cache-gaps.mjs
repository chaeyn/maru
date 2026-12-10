import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";

export const GAP_EDGES_MIN = [1, 5, 15, 60];
export const COLD_READ_SHARE = 0.5;

export const GAP_LABELS = ["< 1 min", "1-5 min", "5-15 min", "15-60 min", "60+ min"];

export function gapLabel(minutes) {
  const index = GAP_EDGES_MIN.findIndex((edge) => minutes < edge);
  return GAP_LABELS[index === -1 ? GAP_LABELS.length - 1 : index];
}

export function gapTable(rows) {
  const first = { n: 0, input: 0, read: 0, write: 0, cold: 0 };
  const buckets = new Map(GAP_LABELS.map((label) => [label, { n: 0, input: 0, read: 0, write: 0, cold: 0 }]));
  const ordered = [...rows].sort((a, b) => (a.conversation === b.conversation ? a.at - b.at : a.conversation < b.conversation ? -1 : 1));
  let previous = null;
  for (const row of ordered) {
    const same = previous !== null && previous.conversation === row.conversation;
    const target = same ? buckets.get(gapLabel((row.at - previous.at) / 60_000)) : first;
    target.n += 1;
    target.input += row.input;
    target.read += row.read;
    target.write += row.write;
    if (row.input > 0 && row.read / row.input < COLD_READ_SHARE) target.cold += 1;
    previous = row;
  }
  return { first, buckets };
}

const pct = (part, whole) => (whole === 0 ? "n/a" : `${((part / whole) * 100).toFixed(1)}%`);

export function renderGapTable(title, table) {
  const lines = [`**${title}**`, "", "| Gap since the previous request | Requests | Cache read / input | Cache write / input | Requests that read under half |", "| --- | ---: | ---: | ---: | ---: |"];
  for (const label of GAP_LABELS) {
    const bucket = table.buckets.get(label);
    if (bucket.n === 0) continue;
    lines.push(`| ${label} | ${String(bucket.n)} | ${pct(bucket.read, bucket.input)} | ${pct(bucket.write, bucket.input)} | ${String(bucket.cold)} |`);
  }
  lines.push(`| First of a conversation | ${String(table.first.n)} | ${pct(table.first.read, table.first.input)} | ${pct(table.first.write, table.first.input)} | ${String(table.first.cold)} |`);
  return lines.join("\n");
}

export function readRows(db) {
  const has = (name) => db.prepare("SELECT 1 FROM sqlite_master WHERE name = ?").get(name) !== undefined;
  if (has("model_usage")) {
    return {
      source: "model_usage",
      rows: db
        .prepare("SELECT conversation_id c, kind, model, wire, input, cache_read r, cache_write w, created_at at FROM model_usage WHERE conversation_id IS NOT NULL AND cache_read IS NOT NULL")
        .all()
        .map((row) => ({ conversation: row.c, kind: row.kind, model: row.model, wire: row.wire, input: row.input, read: row.r, write: row.w ?? 0, at: Date.parse(row.at) })),
    };
  }
  return {
    source: "turn_usage",
    rows: db
      .prepare(
        "SELECT t.conversation_id c, t.trigger tr, u.model, u.wire, u.input, u.cache_read r, u.cache_write w, u.created_at at FROM turn_usage u JOIN turns t ON t.id = u.turn_id WHERE u.cache_read IS NOT NULL",
      )
      .all()
      .map((row) => ({
        conversation: row.c,
        kind: row.tr === "routine" ? "routine" : row.tr === "wake" ? "check-in" : "chat",
        model: row.model,
        wire: row.wire,
        input: row.input,
        read: row.r,
        write: row.w ?? 0,
        at: Date.parse(row.at),
      })),
  };
}

export function report(db, wire, models) {
  const { source, rows } = readRows(db);
  const picked = rows.filter((row) => (wire === undefined || row.wire === wire) && (models === undefined || models.includes(row.model)));
  const out = [`Source table \`${source}\`, ${String(picked.length)} rows with a cache read count${wire === undefined ? "" : `, wire \`${wire}\``}${models === undefined ? "" : `, models ${models.map((m) => `\`${m}\``).join(", ")}`}.`];
  out.push("", renderGapTable("All kinds", gapTable(picked)));
  for (const kind of ["chat", "routine", "check-in"]) {
    const of = picked.filter((row) => row.kind === kind);
    if (of.length > 0) out.push("", renderGapTable(`Kind \`${kind}\` (${String(of.length)} rows)`, gapTable(of)));
  }
  return out.join("\n");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [file, wire, models] = process.argv.slice(2);
  if (file === undefined) {
    process.stderr.write("usage: node bench/cache-gaps.mjs <maru.db> [wire] [model,model]\n");
    process.exit(2);
  }
  const db = new DatabaseSync(file, { readOnly: true });
  process.stdout.write(`${report(db, wire, models?.split(","))}\n`);
  db.close();
}
