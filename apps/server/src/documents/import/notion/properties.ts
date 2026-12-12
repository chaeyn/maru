import { sourceLink } from "../links.js";
import { escapePlain, safeLabel } from "./blocks.js";
import { asString, notionId, recordOf } from "./client.js";

const PATH_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;

const MAPPED = new Set([
  "title",
  "rich_text",
  "number",
  "select",
  "multi_select",
  "status",
  "date",
  "checkbox",
  "url",
  "email",
  "phone",
  "files",
  "relation",
  "created_time",
  "last_edited_time",
  "formula",
  "rollup",
  "people",
  "created_by",
  "last_edited_by",
  "unique_id",
]);

export interface SourceSchema {
  readonly id: string;
  readonly properties: Record<string, unknown>;
}

export interface MappedField {
  readonly key: string;
  readonly notionId: string;
  readonly name: string;
  readonly notionType: string;
  readonly schema: Record<string, unknown> | null;
  readonly skip: string | null;
}

export interface MappedSource {
  readonly id: string;
  readonly fields: readonly MappedField[];
  readonly views: readonly unknown[];
}

export interface HostedPropertyFile {
  readonly name: string;
  readonly url: string;
  readonly expiry: string | null;
}

export interface PropertyValue {
  readonly include: boolean;
  readonly value: unknown;
  readonly title: string | null;
  readonly hosted: readonly HostedPropertyFile[];
  readonly external: readonly string[];
}

interface Assigned {
  readonly name: string;
  readonly notionId: string;
  readonly definition: Record<string, unknown>;
  readonly key: string;
  readonly notionType: string;
}

function propertyKey(notionPropertyId: string, name: string, used: Set<string>): string {
  const fromId = PATH_KEY.test(notionPropertyId) ? notionPropertyId : "";
  const fromName = slug(name);
  const base = fromId.length > 0 ? fromId : fromName.length > 0 ? fromName : "property";
  let key = base;
  let number = 2;
  while (used.has(key)) {
    key = `${base}_${String(number)}`;
    number += 1;
  }
  used.add(key);
  return key;
}

export function mapSources(sources: readonly SourceSchema[]): MappedSource[] {
  const assigned = new Map<string, Map<string, Assigned>>();
  for (const source of sources) {
    const used = new Set<string>();
    const byId = new Map<string, Assigned>();
    for (const [name, value] of Object.entries(source.properties)) {
      const definition = recordOf(value);
      if (definition === null) continue;
      const notionType = asString(definition.type);
      const notionPropertyId = asString(definition.id);
      const key = propertyKey(notionPropertyId.length > 0 ? notionPropertyId : name, name, used);
      const field: Assigned = {
        name,
        notionId: notionPropertyId.length > 0 ? notionPropertyId : key,
        definition,
        key,
        notionType,
      };
      byId.set(field.notionId, field);
    }
    assigned.set(source.id, byId);
  }
  return sources.map((source) => {
    const fields: MappedField[] = [];
    for (const field of assigned.get(source.id)?.values() ?? []) {
      fields.push(toField(source.id, field, assigned));
    }
    return { id: source.id, fields, views: viewsFor(fields) };
  });
}

export function readProperty(
  field: MappedField,
  property: Record<string, unknown> | null,
  paged: readonly unknown[] | null,
  titles: ReadonlyMap<string, string>,
): PropertyValue {
  const empty: PropertyValue = { include: false, value: undefined, title: null, hosted: [], external: [] };
  if (property === null || field.skip !== null || field.notionType === "created_time" || field.notionType === "last_edited_time") {
    return empty;
  }
  if (field.notionType === "title") {
    const rich = richText(richItems(property, paged, "title"), titles);
    const title = rich.words.trim();
    return { ...empty, title: title.length === 0 ? "Untitled" : title };
  }
  if (field.notionType === "rich_text") return textValue(richText(richItems(property, paged, "rich_text"), titles).markdown);
  if (field.notionType === "number") return scalar(property.number, (value) => typeof value === "number" && Number.isFinite(value));
  if (field.notionType === "checkbox") return typeof property.checkbox === "boolean" ? included(property.checkbox) : empty;
  if (field.notionType === "url" || field.notionType === "email" || field.notionType === "phone") {
    return textValue(asString(property[field.notionType]));
  }
  if (field.notionType === "select" || field.notionType === "status") return optionValue(property[field.notionType]);
  if (field.notionType === "multi_select") return idList(property.multi_select);
  if (field.notionType === "date") {
    const date = dateValue(property.date);
    return date === null ? empty : included(date);
  }
  if (field.notionType === "files") return fileValue(paged ?? property.files);
  if (field.notionType === "relation") return relationValue(field, paged ?? property.relation);
  if (field.notionType === "people") return snapshot(peopleNames(paged ?? property.people));
  if (field.notionType === "formula") return snapshot(formulaValue(recordOf(property.formula)));
  if (field.notionType === "rollup") return snapshot(rollupValue(recordOf(property.rollup)));
  if (field.notionType === "created_by" || field.notionType === "last_edited_by") return snapshot(personName(property[field.notionType]));
  if (field.notionType === "unique_id") return snapshot(uniqueText(recordOf(property.unique_id)));
  return empty;
}

export function schemaOf(fields: readonly MappedField[]): Record<string, unknown> {
  const schema: Record<string, unknown> = {};
  for (const field of fields) {
    if (field.schema !== null) schema[field.key] = field.schema;
  }
  return schema;
}

function toField(sourceId: string, field: Assigned, assigned: ReadonlyMap<string, ReadonlyMap<string, Assigned>>): MappedField {
  const skip = skipRule(field.notionType);
  if (skip !== null || field.notionType === "title") {
    return { key: field.key, notionId: field.notionId, name: field.name, notionType: field.notionType, schema: null, skip };
  }
  return {
    key: field.key,
    notionId: field.notionId,
    name: field.name,
    notionType: field.notionType,
    schema: schemaField(sourceId, field, assigned),
    skip: null,
  };
}

function schemaField(
  sourceId: string,
  field: Assigned,
  assigned: ReadonlyMap<string, ReadonlyMap<string, Assigned>>,
): Record<string, unknown> {
  const name = field.name;
  if (field.notionType === "rich_text") return { type: "text", name };
  if (field.notionType === "number") return numberField(name, field.definition);
  if (field.notionType === "select" || field.notionType === "multi_select" || field.notionType === "status") {
    return {
      type: field.notionType === "multi_select" ? "multi_select" : "select",
      name,
      options: optionsOf(field.definition, field.notionType),
    };
  }
  if (field.notionType === "date") return { type: "date", name };
  if (field.notionType === "checkbox") return { type: "checkbox", name };
  if (field.notionType === "url" || field.notionType === "email" || field.notionType === "phone" || field.notionType === "files") {
    return { type: field.notionType, name };
  }
  if (field.notionType === "created_time") return { type: "created", name };
  if (field.notionType === "last_edited_time") return { type: "updated", name };
  if (field.notionType === "relation") return relationField(sourceId, field, assigned);
  return { type: "snapshot", name, origin: snapshotOrigin(field.notionType) };
}

function numberField(name: string, definition: Record<string, unknown>): Record<string, unknown> {
  const format = asString(recordOf(definition.number)?.format);
  return format.length === 0 ? { type: "number", name } : { type: "number", name, format };
}

function relationField(
  sourceId: string,
  field: Assigned,
  assigned: ReadonlyMap<string, ReadonlyMap<string, Assigned>>,
): Record<string, unknown> {
  const target = relationTarget(field.definition);
  const schema: Record<string, unknown> = { type: "relation", name: field.name, owner: true };
  if (target === null) return schema;
  schema.collection = target.databaseId;
  if (target.pairedId === null) return schema;
  const other = assigned.get(target.databaseId)?.get(target.pairedId);
  const pairedKey = other === undefined ? propertyKey(target.pairedId, target.pairedName, new Set()) : other.key;
  schema.paired = pairedKey;
  const otherImported = assigned.has(target.databaseId);
  schema.owner = !otherImported || `${sourceId}:${field.key}` <= `${target.databaseId}:${pairedKey}`;
  return schema;
}

function relationTarget(definition: Record<string, unknown>): {
  readonly databaseId: string;
  readonly pairedId: string | null;
  readonly pairedName: string;
} | null {
  const relation = recordOf(definition.relation);
  if (relation === null) return null;
  let databaseId: string;
  try {
    databaseId = notionId(asString(relation.database_id));
  } catch {
    return null;
  }
  if (asString(relation.type) !== "dual_property") return { databaseId, pairedId: null, pairedName: "" };
  const dual = recordOf(relation.dual_property);
  const pairedId = asString(dual?.synced_property_id);
  if (pairedId.length === 0) return { databaseId, pairedId: null, pairedName: "" };
  return { databaseId, pairedId, pairedName: asString(dual?.synced_property_name) };
}

function optionsOf(definition: Record<string, unknown>, type: string): Record<string, unknown>[] {
  const body = recordOf(definition[type]);
  if (body === null || !Array.isArray(body.options)) return [];
  const groups = new Map<string, string>();
  if (type === "status" && Array.isArray(body.groups)) {
    for (const item of body.groups) {
      const group = recordOf(item);
      if (group === null || !Array.isArray(group.option_ids)) continue;
      const groupName = asString(group.name);
      for (const id of group.option_ids) if (typeof id === "string") groups.set(id, groupName);
    }
  }
  const options: Record<string, unknown>[] = [];
  for (const item of body.options) {
    const option = recordOf(item);
    if (option === null) continue;
    const id = asString(option.id);
    if (id.length === 0) continue;
    const mapped: Record<string, unknown> = { id, name: asString(option.name).length > 0 ? asString(option.name) : id };
    const color = asString(option.color);
    if (color.length > 0) mapped.color = color;
    const group = groups.get(id);
    if (group !== undefined && group.length > 0) mapped.group = group;
    options.push(mapped);
  }
  return options;
}

function viewsFor(fields: readonly MappedField[]): unknown[] {
  const table = { id: "table", name: "Table", type: "table" };
  const status = fields.find((field) => field.notionType === "status" && field.schema !== null);
  if (status === undefined) return [table];
  return [table, { id: "board", name: "Board", type: "board", group: status.key }];
}

function skipRule(type: string): string | null {
  if (type === "button") return "button";
  if (type === "verification") return "verification";
  if (MAPPED.has(type)) return null;
  return `unsupported property: ${type}`;
}

function snapshotOrigin(type: string): string {
  if (type === "formula" || type === "rollup" || type === "unique_id") return type;
  if (type === "people") return "person";
  if (type === "created_by" || type === "last_edited_by") return type;
  return "snapshot";
}

function included(value: unknown): PropertyValue {
  return { include: true, value, title: null, hosted: [], external: [] };
}

function textValue(value: string): PropertyValue {
  return value.length === 0 ? { include: false, value: undefined, title: null, hosted: [], external: [] } : included(value);
}

function scalar(value: unknown, keep: (value: unknown) => boolean): PropertyValue {
  return keep(value) ? included(value) : { include: false, value: undefined, title: null, hosted: [], external: [] };
}

function optionValue(value: unknown): PropertyValue {
  const record = recordOf(value);
  const id = record === null ? "" : asString(record.id);
  return id.length === 0 ? { include: false, value: undefined, title: null, hosted: [], external: [] } : included(id);
}

function idList(value: unknown): PropertyValue {
  if (!Array.isArray(value)) return { include: false, value: undefined, title: null, hosted: [], external: [] };
  const ids: string[] = [];
  for (const item of value) {
    const id = asString(recordOf(item)?.id);
    if (id.length > 0) ids.push(id);
  }
  return ids.length === 0 ? { include: false, value: undefined, title: null, hosted: [], external: [] } : included(ids);
}

function relationValue(field: MappedField, value: unknown): PropertyValue {
  const empty = { include: false, value: undefined, title: null, hosted: [], external: [] };
  if (field.schema?.owner === false) return empty;
  const ids = relationIds(value);
  return { include: true, value: ids, title: null, hosted: [], external: [] };
}

function snapshot(value: unknown): PropertyValue {
  if (value === null || value === undefined) return { include: false, value: undefined, title: null, hosted: [], external: [] };
  if (typeof value === "string" && value.length === 0) return { include: false, value: undefined, title: null, hosted: [], external: [] };
  return included(value);
}

function relationIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const ids: string[] = [];
  for (const item of value) {
    const record = recordOf(item);
    if (record === null) continue;
    const nested = asString(recordOf(record.relation)?.id);
    const raw = nested.length > 0 ? nested : asString(record.id);
    if (raw.length === 0) continue;
    ids.push(dashed(raw));
  }
  return ids;
}

function peopleNames(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const names: string[] = [];
  for (const item of value) {
    const name = personName(recordOf(item)?.people ?? item);
    if (name !== null) names.push(name);
  }
  return names;
}

function personName(value: unknown): string | null {
  const record = recordOf(value);
  if (record === null) return null;
  const name = asString(record.name);
  if (name.length > 0) return name;
  const id = asString(record.id);
  return id.length > 0 ? id : null;
}

function formulaValue(formula: Record<string, unknown> | null): unknown {
  if (formula === null) return null;
  const type = asString(formula.type);
  if (type === "string") return typeof formula.string === "string" ? formula.string : null;
  if (type === "number") return typeof formula.number === "number" ? formula.number : null;
  if (type === "boolean") return typeof formula.boolean === "boolean" ? formula.boolean : null;
  if (type === "date") return dateValue(formula.date);
  return null;
}

function rollupValue(rollup: Record<string, unknown> | null): unknown {
  if (rollup === null) return null;
  const type = asString(rollup.type);
  if (type === "number") return typeof rollup.number === "number" ? rollup.number : null;
  if (type === "string" || type === "text") return typeof rollup.string === "string" ? rollup.string : null;
  if (type === "boolean") return typeof rollup.boolean === "boolean" ? rollup.boolean : null;
  if (type === "date") return dateValue(rollup.date);
  if (type === "array" && Array.isArray(rollup.array)) return rollup.array.map(rollupItem);
  return null;
}

function rollupItem(value: unknown): unknown {
  const record = recordOf(value);
  if (record === null) return value;
  const type = asString(record.type);
  if (type === "number" || type === "string" || type === "boolean" || type === "date") return formulaValue(record);
  return record;
}

function uniqueText(value: Record<string, unknown> | null): string | null {
  if (value === null || typeof value.number !== "number" || !Number.isFinite(value.number)) return null;
  const prefix = asString(value.prefix);
  return prefix.length === 0 ? String(value.number) : `${prefix}-${String(value.number)}`;
}

function dateValue(value: unknown): Record<string, unknown> | null {
  const record = recordOf(value);
  if (record === null) return null;
  const start = asString(record.start);
  if (start.length === 0) return null;
  const out: Record<string, unknown> = { start };
  if (typeof record.end === "string" && record.end.length > 0) out.end = record.end;
  if (typeof record.time_zone === "string" && record.time_zone.length > 0) out.timeZone = record.time_zone;
  return out;
}

function fileValue(value: unknown): PropertyValue {
  const hosted: HostedPropertyFile[] = [];
  const external: string[] = [];
  if (!Array.isArray(value)) return { include: false, value: undefined, title: null, hosted, external };
  for (const item of value) {
    const record = recordOf(item);
    if (record === null) continue;
    const name = asString(record.name);
    if (asString(record.type) === "external") {
      const url = asString(recordOf(record.external)?.url);
      if (url.length > 0) external.push(url);
      continue;
    }
    const file = recordOf(record.file);
    const url = asString(file?.url);
    if (url.length === 0) continue;
    const expiry = asString(file?.expiry_time);
    hosted.push({ name: name.length === 0 ? "file" : name, url, expiry: expiry.length === 0 ? null : expiry });
  }
  return { include: false, value: undefined, title: null, hosted, external };
}

function richItems(property: Record<string, unknown>, paged: readonly unknown[] | null, key: "title" | "rich_text"): unknown[] {
  if (paged !== null) {
    return paged.map((item) => {
      const record = recordOf(item);
      if (record === null) return item;
      return recordOf(record[key]) ?? recordOf(record.rich_text) ?? recordOf(record.title) ?? record;
    });
  }
  return Array.isArray(property[key]) ? property[key] : [];
}

function richText(items: readonly unknown[], titles: ReadonlyMap<string, string>): { readonly markdown: string; readonly words: string } {
  const parts = items.map((item) => richItem(item, titles));
  return { markdown: parts.map((part) => part.markdown).join(""), words: parts.map((part) => part.words).join("") };
}

function richItem(value: unknown, titles: ReadonlyMap<string, string>): { readonly markdown: string; readonly words: string } {
  const record = recordOf(value);
  if (record === null) return { markdown: "", words: "" };
  const plain = asString(record.plain_text);
  if (record.type === "mention") return mention(record, plain, titles);
  const annotations = recordOf(record.annotations) ?? {};
  let markdown = annotations.code === true && !plain.includes("`") ? `\`${plain}\`` : escapePlain(plain);
  if (annotations.bold === true) markdown = `**${markdown}**`;
  if (annotations.italic === true) markdown = `*${markdown}*`;
  if (annotations.strikethrough === true) markdown = `~~${markdown}~~`;
  const href = linkHref(record);
  if (href !== null) markdown = `[${markdown}](${href})`;
  return { markdown, words: plain };
}

function mention(
  record: Record<string, unknown>,
  plain: string,
  titles: ReadonlyMap<string, string>,
): { readonly markdown: string; readonly words: string } {
  const body = recordOf(record.mention);
  const type = body === null ? "" : asString(body.type);
  if (type !== "page" && type !== "database") return { markdown: escapePlain(plain), words: plain };
  const raw = type === "page" ? recordOf(body?.page)?.id : recordOf(body?.database)?.id;
  const id = dashed(asString(raw));
  const visible = plain.trim().length > 0 ? plain : (titles.get(id) ?? id);
  const label = safeLabel(visible);
  return { markdown: sourceLink(escapePlain(label), id), words: label };
}

function linkHref(record: Record<string, unknown>): string | null {
  const href = asString(record.href);
  const text = recordOf(record.text);
  const url = href.length > 0 ? href : asString(recordOf(text?.link)?.url);
  if (url.length === 0) return null;
  for (const char of url) {
    if (char === " " || char === "\n" || char === "\r" || char === "\t" || char === "(" || char === ")") return null;
  }
  return url;
}

function dashed(value: string): string {
  try {
    return notionId(value);
  } catch {
    return value;
  }
}

function slug(name: string): string {
  let out = "";
  for (const char of name) {
    if (/[A-Za-z0-9]/.test(char)) out += char;
    else if (out.length === 0 || out.endsWith("_")) continue;
    else out += "_";
  }
  out = out.replace(/_+$/g, "");
  if (/^[0-9]/.test(out)) out = `_${out}`;
  return PATH_KEY.test(out) ? out : "";
}
