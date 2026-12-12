#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({
  options: {
    data: { type: "string" },
    set: { type: "string" },
    clips: { type: "string", default: "100" },
    long: { type: "string", default: "4" },
    worker: { type: "string" },
    out: { type: "string" },
  },
});
if (values.data === undefined || values.set === undefined || process.platform !== "linux") {
  process.stderr.write("usage (Linux): node scripts/voice-stt-measure.mjs --data <data folder with voice/> --set <FLEURS folder with test.tsv and test/*.wav> [--clips 100] [--long 4] [--worker nano-worker.ts] [--out result.json]\n");
  process.exit(2);
}

const dist = new URL("../apps/server/dist/voice/", import.meta.url);
const { cohereNano } = await import(new URL("nano.js", dist).href);
const { replay } = await import(new URL("registry.js", dist).href);

async function pcm16(path) {
  const wav = await readFile(path);
  let at = 12;
  while (at + 8 <= wav.length) {
    const id = wav.toString("ascii", at, at + 4);
    const size = wav.readUInt32LE(at + 4);
    if (id === "data") {
      const data = wav.subarray(at + 8, at + 8 + size);
      if (wav.readUInt16LE(20) === 1) return data;
      const out = Buffer.alloc(data.length / 2);
      for (let i = 0; i < data.length / 4; i++) out.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(data.readFloatLE(4 * i) * 32767))), 2 * i);
      return out;
    }
    at += 8 + size + (size % 2);
  }
  throw new Error(`${path} has no data chunk`);
}

const rows = (await readFile(join(values.set, "test.tsv"), "utf8"))
  .split("\n")
  .filter((line) => line.length > 0)
  .map((line) => line.split("\t"))
  .map((cols) => ({ file: cols[1], text: cols[2] }));
const clips = [];
for (const row of rows.slice(0, Number(values.clips))) clips.push({ long: false, text: row.text, audio: await pcm16(join(values.set, "test", row.file)) });
for (let group = 0; group < Number(values.long); group++) {
  const members = rows.slice(rows.length - 8 * (group + 1), rows.length - 8 * group);
  const parts = [];
  for (const row of members) parts.push(await pcm16(join(values.set, "test", row.file)), Buffer.alloc(16_000));
  clips.push({ long: true, text: members.map((row) => row.text).join(" "), audio: Buffer.concat(parts) });
}

const letters = (text) => [...text.normalize("NFC").toLowerCase().replaceAll(/[^\p{L}\p{N}]/gu, "")];
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

async function memory(pid) {
  const status = await readFile(`/proc/${String(pid)}/status`, "utf8").catch(() => "");
  const kb = (key) => Number(new RegExp(`^${key}:\\s+(\\d+)`, "m").exec(status)?.[1] ?? 0) * 1024;
  return { hwm: kb("VmHWM"), anon: kb("RssAnon") };
}

const signal = new AbortController().signal;
const stt = cohereNano({ dataDir: values.data, installed: () => Promise.resolve(true), ...(values.worker === undefined ? {} : { worker: values.worker }) });
let peakAnon = 0;
const watch = setInterval(() => {
  const pid = stt.pid();
  if (pid !== null) void memory(pid).then((now) => (peakAnon = Math.max(peakAnon, now.anon)));
}, 5);
const hear = async (audio) => {
  const started = performance.now();
  let text = "";
  for await (const chunk of stt.stream(replay([audio]), { language: "ko", signal })) text += chunk.text;
  return { text, ms: performance.now() - started };
};

const cold = await hear(Buffer.alloc(16_000 * 2));
const loadedRss = (await memory(stt.pid())).hwm;
let decodeMs = 0;
let seconds = 0;
const score = { all: [0, 0], long: [0, 0] };
const heard = [];
for (const clip of clips) {
  const { text, ms } = await hear(clip.audio);
  decodeMs += ms;
  seconds += clip.audio.length / 32_000;
  const reference = letters(clip.text);
  const errors = distance(reference, letters(text));
  for (const key of clip.long ? ["all", "long"] : ["all"]) {
    score[key][0] += errors;
    score[key][1] += reference.length;
  }
  heard.push({ reference: clip.text, heard: text, errors });
}
clearInterval(watch);
const peak = await memory(stt.pid());
stt.stop();
const mib = (bytes) => Math.round(bytes / 2 ** 20);
const result = {
  clips: clips.length,
  audioSeconds: Math.round(seconds),
  coldStartMs: Math.round(cold.ms),
  loadedRssMiB: mib(loadedRss),
  peakRssMiB: mib(peak.hwm),
  peakAnonMiB: mib(peakAnon),
  rtf: Number((decodeMs / 1000 / seconds).toFixed(4)),
  cer: Number(((100 * score.all[0]) / score.all[1]).toFixed(2)),
  longCer: score.long[1] === 0 ? null : Number(((100 * score.long[0]) / score.long[1]).toFixed(2)),
};
process.stdout.write(`${JSON.stringify(result, null, 1)}\n`);
if (values.out !== undefined) await writeFile(values.out, `${JSON.stringify({ ...result, heard }, null, 1)}\n`);
