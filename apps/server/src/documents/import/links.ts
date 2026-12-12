import { whitespaceNormalize } from "./plaintext.js";

const SOURCE_LINK = /\[([^\]]*)\]\(maru:\/\/source\/([^)#\s]+)(#[^)\s]*)?\)/g;
const DOCUMENT_LINK = /\[([^\]]*)\]\(maru:\/\/document\/([^)#\s]+)(#[^)\s]*)?\)/g;

export function sourceLink(label: string, sourceId: string, heading?: string): string {
  const suffix = heading === undefined || heading.length === 0 ? "" : `#${heading}`;
  return `[${label}](maru://source/${encodeURIComponent(sourceId)}${suffix})`;
}

function documentLink(label: string, documentId: string, heading?: string): string {
  const suffix = heading === undefined || heading.length === 0 ? "" : `#${heading}`;
  return `[${label}](maru://document/${documentId}${suffix})`;
}

function decodeSource(encoded: string): string | null {
  try {
    return decodeURIComponent(encoded);
  } catch {
    return null;
  }
}

function headingOf(raw: string | undefined): string | undefined {
  if (raw === undefined || raw.length < 2) return undefined;
  return raw.slice(1);
}

export function resolveSourceLinks(body: string, sourceToDocument: ReadonlyMap<string, string>): string {
  SOURCE_LINK.lastIndex = 0;
  return body.replace(SOURCE_LINK, (full, label: string, encoded: string, hash: string | undefined) => {
    const sourceId = decodeSource(encoded);
    if (sourceId === null) return full;
    const documentId = sourceToDocument.get(sourceId);
    if (documentId === undefined) return full;
    return documentLink(label, documentId, headingOf(hash));
  });
}

export function canonicalBody(body: string, sourceToDocument: ReadonlyMap<string, string>): string {
  const resolved = resolveSourceLinks(body, sourceToDocument);
  DOCUMENT_LINK.lastIndex = 0;
  return whitespaceNormalize(resolved);
}

interface UnresolvedLink {
  readonly label: string;
  readonly target: string;
}

export function unresolvedSourceLinks(body: string): UnresolvedLink[] {
  const found: UnresolvedLink[] = [];
  SOURCE_LINK.lastIndex = 0;
  for (const match of body.matchAll(SOURCE_LINK)) {
    const label = match[1] ?? "";
    const encoded = match[2] ?? "";
    const target = decodeSource(encoded);
    if (target !== null) found.push({ label, target });
  }
  return found;
}

export function internalLinkCount(body: string): number {
  const documents = body.match(/maru:\/\/document\//g);
  const sources = body.match(/maru:\/\/source\//g);
  return (documents?.length ?? 0) + (sources?.length ?? 0);
}
