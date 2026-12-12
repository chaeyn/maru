import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { addConnection } from "../connectors/connectors.js";
import { MethodError } from "../protocol/errors.js";
import { installPlugin } from "../plugins/install.js";
import type { SecretStore } from "../secrets/store.js";

const SEEDED = "desktop.plugin.seeded";
const CONNECTOR = "desktop";

export function seedDesktopPlugin(db: DatabaseSync, dataDir: string, now: string, from: string = import.meta.url): void {
  if (flagSet(db)) return;
  const folder = shippedDesktopPlugin(from);
  if (folder === null) return;
  try {
    installPlugin(db, dataDir, { key: "desktop-plugin-seed", folder }, now, "local");
  } catch (error) {
    if (error instanceof MethodError && error.code === "conflict") {
      writeFlag(db);
      return;
    }
    throw error;
  }
  writeFlag(db);
}

function shippedDesktopPlugin(from: string = import.meta.url): string | null {
  let dir = dirname(fileURLToPath(from));
  for (let depth = 0; depth < 8; depth += 1) {
    const folder = join(dir, "plugins", "desktop");
    if (existsSync(join(folder, "plugin.json"))) return folder;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

export async function ensureDesktopConnection(db: DatabaseSync, secrets: SecretStore, now: string): Promise<void> {
  const connector = db.prepare("SELECT id FROM connectors WHERE id = ?").get(CONNECTOR);
  if (connector === undefined) return;
  const existing = db.prepare("SELECT id FROM connections WHERE connector_id = ? LIMIT 1").get(CONNECTOR);
  if (existing !== undefined) return;
  await addConnection(db, secrets, { id: CONNECTOR, connector: CONNECTOR, label: CONNECTOR }, now);
}

function flagSet(db: DatabaseSync): boolean {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(SEEDED) as { value?: unknown } | undefined;
  return row !== undefined;
}

function writeFlag(db: DatabaseSync): void {
  db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(
    SEEDED,
    "true",
  );
}
