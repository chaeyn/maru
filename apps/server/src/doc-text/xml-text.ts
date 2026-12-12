import { DocTextError } from "./errors.js";
import type { ZipArchive } from "./zip.js";

type Flow = {
  readonly text: string;
  readonly para: string;
  readonly tab: readonly string[];
  readonly breaks: readonly string[];
};

const TAG = /<(\/?)(?:[A-Za-z_][\w.-]*:)?([A-Za-z_][\w.-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;

function decodeXml(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|amp|quot|apos);/gi, (found, name: string) => {
    const lower = name.toLowerCase();
    if (lower === "lt") return "<";
    if (lower === "gt") return ">";
    if (lower === "amp") return "&";
    if (lower === "quot") return '"';
    if (lower === "apos") return "'";
    const code = lower.startsWith("#x") ? Number.parseInt(lower.slice(2), 16) : Number.parseInt(lower.slice(1), 10);
    if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return found;
    return String.fromCodePoint(code);
  });
}

function clean(xml: string): string {
  return xml
    .replace(/<\?[\s\S]*?\?>/g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_found, inner: string) => inner.replace(/&/g, "&amp;").replace(/</g, "&lt;"));
}

function flowText(xml: string, flow: Flow): string {
  let out = "";
  let depth = 0;
  let skip = 0;
  for (const match of clean(xml).matchAll(TAG)) {
    const chars = match[5];
    if (chars !== undefined) {
      if (depth > 0) out += decodeXml(chars);
      continue;
    }
    const closing = match[1] === "/";
    const name = match[2] ?? "";
    const selfClosing = match[4] === "/";
    if (name === "tabs") {
      if (closing) skip = Math.max(0, skip - 1);
      else if (!selfClosing) skip += 1;
      continue;
    }
    if (skip > 0) continue;
    if (name === flow.text) {
      if (closing) depth = Math.max(0, depth - 1);
      else if (!selfClosing) depth += 1;
      continue;
    }
    if (!closing && flow.tab.includes(name)) out += "\t";
    else if (!closing && flow.breaks.includes(name)) out += "\n";
    else if (name === flow.para && (closing || selfClosing)) out += "\n";
  }
  return tidy(out);
}

function tidy(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function numbered(zip: ZipArchive, pattern: RegExp): string[] {
  return zip
    .names()
    .map((name) => ({ name, match: pattern.exec(name) }))
    .filter((item): item is { name: string; match: RegExpExecArray } => item.match !== null)
    .sort((left, right) => Number(left.match[1]) - Number(right.match[1]))
    .map((item) => item.name);
}

export function isHwpx(zip: ZipArchive): boolean {
  if (zip.has("mimetype") && zip.text("mimetype").trim() === "application/hwp+zip") return true;
  return zip.has("Contents/section0.xml");
}

export function hwpxText(zip: ZipArchive): string {
  const sections = numbered(zip, /^Contents\/section(\d+)\.xml$/);
  if (sections.length === 0) throw new DocTextError("the HWPX file has no sections");
  const flow = { text: "t", para: "p", tab: ["tab"], breaks: ["lineBreak"] };
  return tidy(sections.map((name) => flowText(zip.text(name), flow)).join("\n\n"));
}

export function docxText(zip: ZipArchive): string {
  const flow = { text: "t", para: "p", tab: ["tab"], breaks: ["br", "cr"] };
  return flowText(zip.text("word/document.xml"), flow);
}

export function pptxText(zip: ZipArchive): string {
  const slides = numbered(zip, /^ppt\/slides\/slide(\d+)\.xml$/);
  const flow = { text: "t", para: "p", tab: [], breaks: ["br"] };
  return tidy(slides.map((name, index) => `# Slide ${String(index + 1)}\n${flowText(zip.text(name), flow)}`).join("\n\n"));
}

function attribute(attributes: string, name: string): string | undefined {
  const match = new RegExp(`(?:^|\\s)(?:[\\w.-]+:)?${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attributes);
  const value = match?.[1] ?? match?.[2];
  return value === undefined ? undefined : decodeXml(value);
}

function sharedStrings(zip: ZipArchive): string[] {
  if (!zip.has("xl/sharedStrings.xml")) return [];
  const xml = clean(zip.text("xl/sharedStrings.xml")).replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, "");
  const list: string[] = [];
  for (const match of xml.matchAll(/<(?:\w+:)?si\b[^>]*>([\s\S]*?)<\/(?:\w+:)?si>/g)) {
    let text = "";
    for (const piece of (match[1] ?? "").matchAll(/<(?:\w+:)?t\b[^>]*>([\s\S]*?)<\/(?:\w+:)?t>/g)) text += decodeXml(piece[1] ?? "");
    list.push(text);
  }
  return list;
}

function sheetFiles(zip: ZipArchive): { readonly name: string; readonly path: string }[] {
  const workbook = zip.has("xl/workbook.xml") ? clean(zip.text("xl/workbook.xml")) : "";
  const rels = zip.has("xl/_rels/workbook.xml.rels") ? clean(zip.text("xl/_rels/workbook.xml.rels")) : "";
  const targets = new Map<string, string>();
  for (const match of rels.matchAll(/<(?:\w+:)?Relationship\b([^>]*)\/?>/g)) {
    const id = attribute(match[1] ?? "", "Id");
    const target = attribute(match[1] ?? "", "Target");
    if (id !== undefined && target !== undefined) targets.set(id, target);
  }
  const sheets: { name: string; path: string }[] = [];
  for (const match of workbook.matchAll(/<(?:\w+:)?sheet\b([^>]*)\/?>/g)) {
    const name = attribute(match[1] ?? "", "name") ?? `Sheet ${String(sheets.length + 1)}`;
    const target = targets.get(attribute(match[1] ?? "", "id") ?? "");
    if (target === undefined) continue;
    const path = target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`;
    if (zip.has(path)) sheets.push({ name, path });
  }
  if (sheets.length > 0) return sheets;
  return numbered(zip, /^xl\/worksheets\/sheet(\d+)\.xml$/).map((path, index) => ({ name: `Sheet ${String(index + 1)}`, path }));
}

function columnIndex(reference: string | undefined, fallback: number): number {
  const letters = /^([A-Z]+)/.exec(reference ?? "")?.[1];
  if (letters === undefined) return fallback;
  let index = 0;
  for (const letter of letters) index = index * 26 + (letter.charCodeAt(0) - 64);
  return index - 1;
}

export function xlsxText(zip: ZipArchive): string {
  const strings = sharedStrings(zip);
  const parts: string[] = [];
  for (const sheet of sheetFiles(zip)) {
    const xml = clean(zip.text(sheet.path));
    const lines: string[] = [];
    for (const row of xml.matchAll(/<(?:\w+:)?row\b[^>]*>([\s\S]*?)<\/(?:\w+:)?row>/g)) {
      const cells: string[] = [];
      for (const cell of (row[1] ?? "").matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
        const attributes = cell[1] ?? "";
        const body = cell[2] ?? "";
        const type = attribute(attributes, "t");
        const value = /<(?:\w+:)?v\b[^>]*>([\s\S]*?)<\/(?:\w+:)?v>/.exec(body)?.[1];
        let text = "";
        if (type === "s") text = strings[Number(value)] ?? "";
        else if (type === "inlineStr") {
          for (const piece of body.matchAll(/<(?:\w+:)?t\b[^>]*>([\s\S]*?)<\/(?:\w+:)?t>/g)) text += decodeXml(piece[1] ?? "");
        } else if (type === "b") text = value === "1" ? "TRUE" : value === undefined ? "" : "FALSE";
        else text = decodeXml(value ?? "");
        const column = columnIndex(attribute(attributes, "r"), cells.length);
        while (cells.length < column) cells.push("");
        cells[column] = text.replace(/[\t\r\n]+/g, " ");
      }
      lines.push(cells.join("\t"));
    }
    parts.push(`# ${sheet.name}\n${tidy(lines.join("\n"))}`);
  }
  return tidy(parts.join("\n\n"));
}
