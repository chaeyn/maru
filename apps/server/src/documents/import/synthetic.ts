import { internalLinkCount, sourceLink } from "./links.js";
import type { ConvertedDocument, ImportCounts, ImportKind, DocumentImportReader } from "./types.js";

const CREATED = "2026-01-02T03:04:05.000Z";
const UPDATED = "2026-01-03T03:04:05.000Z";

const SCHEMA = {
  status: {
    type: "select",
    name: "Status",
    options: [{ id: "open", name: "Open", color: "blue" }],
  },
};

const VIEWS = [{ id: "all", name: "All", type: "table" }];

export type SyntheticBreak =
  | "missing"
  | "counts"
  | "attachments"
  | "links"
  | "text"
  | "rerun"
  | "confirm";

interface SyntheticOptions {
  readonly label: string;
  readonly kind?: ImportKind;
  readonly break?: SyntheticBreak;
}

export function syntheticReader(options: SyntheticOptions): DocumentImportReader {
  const kind = options.kind ?? "notion";
  const broken = options.break;
  let generation = 0;
  let last: readonly ConvertedDocument[] | null = null;

  function documents(): readonly ConvertedDocument[] {
    const built = buildDocuments(generation, broken);
    generation += 1;
    last = built;
    return built;
  }

  return {
    kind,
    label: options.label,
    ownerConfirmed: broken !== "confirm",
    sourceCounts(): ImportCounts {
      return countsFor(last ?? buildDocuments(generation, broken), broken);
    },
    skipped: () => [{ rule: ".obsidian", count: 2, role: "other" }],
    missing: () =>
      broken === "missing" ? [{ sourceId: "page-missing", reason: "not shared", role: "page", title: "Hidden" }] : [],
    attachmentFailures: () =>
      broken === "attachments" ? [{ page: "row-one", name: "spec.pdf", reason: "download failed" }] : [],
    externalFiles: () => [{ page: "page-plan", url: "https://example.com/spec" }],
    brokenTargets: () => ["page-gone"],
    documents,
  };
}

function buildDocuments(generation: number, broken: SyntheticBreak | undefined): ConvertedDocument[] {
  const planBody = `Ship the documents.\n\n${sourceLink("Tasks", "col-tasks")}`;
  const planPlain = broken === "text" ? "Ship the documents. Tasks edited" : "Ship the documents. Tasks";
  const altLink = broken === "links" ? `\n${sourceLink("Absent", "page-absent")}` : "";
  const altPlain = broken === "links" ? "A different plan. Gone Absent" : "A different plan. Gone";
  const documents: ConvertedDocument[] = [
    document("page-plan", "Plan", planBody, planPlain, null, "a0"),
    document("page-plan-copy", "Plan", planBody, "Ship the documents. Tasks", null, "a1"),
    document(
      "page-plan-alt",
      "Plan",
      `A different plan.\n\n${sourceLink("Gone", "page-gone")}${altLink}`,
      altPlain,
      null,
      "a2",
    ),
  ];
  for (let index = 0; index < 4; index += 1) {
    const edited = broken === "rerun" && generation > 0 && index === 0;
    const body = edited ? "Filler zero was edited." : `Filler ${String(index)}.`;
    documents.push(document(`page-filler-${String(index)}`, `Document ${String(index)}`, body, body, null, `a${String(index + 3)}`));
  }
  documents.push({
    sourceId: "col-tasks",
    kind: "collection",
    parentSourceId: null,
    position: "a7",
    title: "Tasks",
    body: "",
    created: CREATED,
    updated: UPDATED,
    sourcePlain: "",
    props: {},
    schema: SCHEMA,
    views: VIEWS,
  });
  documents.push({
    sourceId: "row-one",
    kind: "page",
    parentSourceId: "col-tasks",
    position: "a0",
    title: "Write the spec",
    body: "Draft.",
    created: CREATED,
    updated: UPDATED,
    sourcePlain: "Draft.",
    props: { status: "open" },
    attachments: [{ name: "spec.pdf" }],
  });
  return documents;
}

function document(
  sourceId: string,
  title: string,
  body: string,
  sourcePlain: string,
  parentSourceId: string | null,
  position: string,
): ConvertedDocument {
  return {
    sourceId,
    kind: "page",
    parentSourceId,
    position,
    title,
    body,
    created: CREATED,
    updated: UPDATED,
    sourcePlain,
    props: {},
  };
}

function countsFor(documents: readonly ConvertedDocument[], broken: SyntheticBreak | undefined): ImportCounts {
  let pages = 0;
  let collections = 0;
  let rows = 0;
  let attachments = 0;
  let internalLinks = 0;
  for (const item of documents) {
    internalLinks += internalLinkCount(item.body);
    attachments += item.attachments?.length ?? 0;
    if (item.kind === "collection") collections += 1;
    else if (item.parentSourceId !== null) rows += 1;
    else pages += 1;
  }
  if (broken === "missing") pages += 1;
  if (broken === "counts") pages += 50;
  return {
    pages,
    collections,
    rows,
    properties: [{ name: "Tasks", count: 1 }],
    propertyValues: [{ name: "Status", count: 1 }],
    relationEdges: [],
    attachments,
    internalLinks,
  };
}
