import type { DatabaseSync } from "node:sqlite";
import { json } from "../db/rows.js";
import { acpAuthMethod, engineAuthSettingKey, type AcpEngineEntry } from "../engines/acp-engines.js";
import type { SecretStore } from "../secrets/store.js";

export function engineTokenId(engine: string): string {
  return `engine:${engine}`;
}

async function readEngineToken(secrets: SecretStore | undefined, engine: string): Promise<string | null> {
  if (secrets === undefined || secrets.locked()) return null;
  try {
    return await secrets.get(engineTokenId(engine));
  } catch {
    return null;
  }
}

export async function engineTokenEnv(secrets: SecretStore | undefined, entry: AcpEngineEntry): Promise<Readonly<Record<string, string>>> {
  const name = entry.signIn.tokenEnv;
  if (name === null) return {};
  const token = await readEngineToken(secrets, entry.name);
  return token === null ? {} : { [name]: token };
}

export function engineAuthMethod(db: DatabaseSync, entry: AcpEngineEntry, deviceId: string | null): string | undefined {
  return acpAuthMethod(entry, {
    account: settingText(db, engineAuthSettingKey(entry.name)),
    device: deviceId === null ? null : settingText(db, engineAuthSettingKey(entry.name, deviceId)),
  });
}

function settingText(db: DatabaseSync, key: string): string | null {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
  if (row === undefined) return null;
  let parsed: unknown;
  try {
    parsed = json(row, "value");
  } catch {
    return null;
  }
  return typeof parsed === "string" && parsed.length > 0 ? parsed : null;
}
