import { DatabaseSync, type SQLOutputValue, type StatementSync } from "node:sqlite";
import { rewriteDocumentAddresses } from "./document-addresses.js";
import { MIGRATIONS, type Migration } from "./schema.js";

export const DEFAULT_BUSY_TIMEOUT_MS = 5_000;

export const APPEND_EVENT_SQL =
  "INSERT INTO events (type, ref, created_at) VALUES (?, ?, ?) RETURNING seq, type, ref, created_at";

const EVENTS_AFTER_SQL =
  "SELECT seq, type, ref, created_at FROM events WHERE seq > ? ORDER BY seq ASC";

const SCHEMA_MIGRATIONS_SQL = `
CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  applied_at TEXT NOT NULL
)`;

interface OpenDatabaseOptions {
  readonly timeoutMs?: number;
}

export interface NewEvent {
  readonly type: string;
  readonly ref?: string | null;
  readonly createdAt?: string;
}

export interface StoredEvent {
  readonly seq: number;
  readonly type: string;
  readonly ref: string | null;
  readonly createdAt: string;
}

const insertEvents = new WeakMap<DatabaseSync, StatementSync>();
const eventsAfterStatements = new WeakMap<DatabaseSync, StatementSync>();

export function openDatabase(filename: string, options?: OpenDatabaseOptions): DatabaseSync {
  const timeoutMs = options?.timeoutMs ?? DEFAULT_BUSY_TIMEOUT_MS;
  if (!Number.isFinite(timeoutMs) || timeoutMs < 0) {
    throw new Error("timeoutMs must be a non-negative finite number");
  }
  const db = new DatabaseSync(filename, {
    enableForeignKeyConstraints: true,
    timeout: timeoutMs,
  });
  db.exec("PRAGMA journal_mode = WAL");
  return db;
}

export function migrate(db: DatabaseSync, migrations: readonly Migration[] = MIGRATIONS): void {
  if (db.isTransaction) {
    throw new Error("migrate must run outside a transaction");
  }
  assertMigrationList(migrations);
  db.exec(SCHEMA_MIGRATIONS_SQL);
  const recorded = appliedVersions(db);
  const known = new Set(migrations.map((migration) => migration.version));
  for (const version of recorded) {
    if (!known.has(version)) {
      throw new Error(`database has unknown migration version ${String(version)}`);
    }
  }
  const latestKnown = migrations.at(-1)?.version ?? 0;
  const newestApplied = maxVersion(recorded);
  if (newestApplied > latestKnown) {
    throw new Error(
      `database schema version ${String(newestApplied)} is newer than this build (${String(latestKnown)})`,
    );
  }
  reconcileLegacyChatGptVersion(db, migrations);
  const applied = appliedVersions(db);
  for (const migration of migrations) {
    if (applied.has(migration.version)) continue;
    applyMigration(db, migration);
    applied.add(migration.version);
  }
}

export function withTransaction<T>(db: DatabaseSync, fn: () => T): T {
  if (db.isTransaction) {
    return fn();
  }
  db.exec("BEGIN IMMEDIATE");
  let open = true;
  try {
    const result = fn();
    db.exec("COMMIT");
    open = false;
    return result;
  } catch (error) {
    if (open) {
      db.exec("ROLLBACK");
    }
    throw error;
  }
}

export function appendEvent(db: DatabaseSync, event: NewEvent): StoredEvent {
  if (event.type.length === 0) {
    throw new Error("event type must not be empty");
  }
  const createdAt = event.createdAt ?? nowIso();
  if (createdAt.length === 0) {
    throw new Error("event createdAt must not be empty");
  }
  const row = insertEvent(db).get(event.type, event.ref ?? null, createdAt);
  if (row === undefined) {
    throw new Error("event insert did not return a row");
  }
  return readEvent(row);
}

export function newestSeq(db: DatabaseSync): number {
  const row = db.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'events'").get();
  const value = row?.seq;
  return typeof value === "number" ? value : 0;
}

export function eventsAfter(db: DatabaseSync, seq: number): StoredEvent[] {
  if (!Number.isSafeInteger(seq) || seq < 0) {
    throw new Error("seq must be a non-negative integer");
  }
  return eventsAfterStatement(db)
    .all(seq)
    .map((row) => readEvent(row));
}

function insertEvent(db: DatabaseSync): StatementSync {
  const cached = insertEvents.get(db);
  if (cached !== undefined) return cached;
  const statement = db.prepare(APPEND_EVENT_SQL);
  insertEvents.set(db, statement);
  return statement;
}

function eventsAfterStatement(db: DatabaseSync): StatementSync {
  const cached = eventsAfterStatements.get(db);
  if (cached !== undefined) return cached;
  const statement = db.prepare(EVENTS_AFTER_SQL);
  eventsAfterStatements.set(db, statement);
  return statement;
}

function reconcileLegacyChatGptVersion(db: DatabaseSync, migrations: readonly Migration[]): void {
  const entrySkips = migrations.find((migration) => migration.version === 5 && migration.name === "entry_skips");
  const chatGpt = migrations.find((migration) => migration.version === 6 && migration.name === "chatgpt_account");
  if (entrySkips === undefined || chatGpt === undefined) return;
  if (migrationName(db, 5) !== "chatgpt_account") return;
  const recorded6 = migrationName(db, 6);
  if (recorded6 !== undefined && recorded6 !== chatGpt.name) return;
  if (recorded6 === undefined && !accountsHasClientId(db)) {
    throw new Error("version 5 is named chatgpt_account but accounts has no client_id column");
  }
  db.exec("BEGIN IMMEDIATE");
  try {
    const name5 = migrationName(db, 5);
    const name6 = migrationName(db, 6);
    if (name5 !== "chatgpt_account" || (name6 !== undefined && name6 !== chatGpt.name)) {
      db.exec("ROLLBACK");
      return;
    }
    if (!tableExists(db, "entry_skips")) db.exec(entrySkips.sql);
    db.prepare("UPDATE schema_migrations SET name = ? WHERE version = 5 AND name = 'chatgpt_account'").run(
      entrySkips.name,
    );
    if (name6 === undefined) {
      db.prepare("INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)").run(
        chatGpt.version,
        chatGpt.name,
        nowIso(),
      );
    }
    db.exec("COMMIT");
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
}

function migrationName(db: DatabaseSync, version: number): string | undefined {
  const row = db.prepare("SELECT name FROM schema_migrations WHERE version = ?").get(version);
  if (row === undefined) return undefined;
  return textCell(row, "name");
}

function accountsHasClientId(db: DatabaseSync): boolean {
  const rows = db.prepare("PRAGMA table_info(accounts)").all();
  return rows.some((row) => row.name === "client_id");
}

function tableExists(db: DatabaseSync, name: string): boolean {
  const row = db.prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
  return row !== undefined;
}

function applyMigration(db: DatabaseSync, migration: Migration): void {
  const relaxed = migration.foreignKeys === "off";
  if (relaxed) db.exec("PRAGMA foreign_keys = OFF");
  try {
    db.exec("BEGIN IMMEDIATE");
    try {
      db.exec(migration.sql);
      if (migration.name === "documents") rewriteDocumentAddresses(db);
      if (relaxed) {
        const violations = db.prepare("PRAGMA foreign_key_check").all();
        if (violations.length > 0) {
          throw new Error(`migration ${migration.name} leaves foreign key violations`);
        }
      }
      db.prepare("INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)").run(
        migration.version,
        migration.name,
        nowIso(),
      );
      db.exec("COMMIT");
    } catch (error) {
      if (db.isTransaction) {
        db.exec("ROLLBACK");
      }
      throw error;
    }
  } finally {
    if (relaxed) db.exec("PRAGMA foreign_keys = ON");
  }
}

function assertMigrationList(migrations: readonly Migration[]): void {
  let previous = 0;
  for (const migration of migrations) {
    if (!Number.isSafeInteger(migration.version) || migration.version <= previous) {
      throw new Error(`migration versions must increase: ${migration.name}`);
    }
    if (migration.name.length === 0) {
      throw new Error(`migration ${String(migration.version)} has an empty name`);
    }
    previous = migration.version;
  }
}

function appliedVersions(db: DatabaseSync): Set<number> {
  const versions = new Set<number>();
  const rows = db.prepare("SELECT version FROM schema_migrations").all();
  for (const row of rows) {
    versions.add(integerCell(row, "version"));
  }
  return versions;
}

function maxVersion(versions: ReadonlySet<number>): number {
  let max = 0;
  for (const version of versions) {
    if (version > max) max = version;
  }
  return max;
}

function readEvent(row: Record<string, SQLOutputValue>): StoredEvent {
  return {
    seq: integerCell(row, "seq"),
    type: textCell(row, "type"),
    ref: textOrNullCell(row, "ref"),
    createdAt: textCell(row, "created_at"),
  };
}

function cell(row: Record<string, SQLOutputValue>, key: string): SQLOutputValue {
  const value = row[key];
  if (value === undefined) {
    throw new Error(`missing column ${key}`);
  }
  return value;
}

function integerCell(row: Record<string, SQLOutputValue>, key: string): number {
  const value = cell(row, key);
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new Error(`expected ${key} to be an integer`);
  }
  return value;
}

function textCell(row: Record<string, SQLOutputValue>, key: string): string {
  const value = cell(row, key);
  if (typeof value !== "string") {
    throw new Error(`expected ${key} to be text`);
  }
  return value;
}

function textOrNullCell(row: Record<string, SQLOutputValue>, key: string): string | null {
  const value = cell(row, key);
  if (value === null) return null;
  if (typeof value !== "string") {
    throw new Error(`expected ${key} to be text or null`);
  }
  return value;
}

function nowIso(): string {
  return new Date().toISOString();
}
