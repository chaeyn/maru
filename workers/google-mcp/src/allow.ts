export type AllowKv = {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
};

export const ALLOW_PREFIX = "allow:";
const ACCOUNT_PREFIX = "account:";
export const INDEX_MAX = 100;
export const INVITE_ONLY = "This gateway is invite-only. Ask its owner to add your account.";

const DOMAIN = /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/;
const LOCAL = /^[^\s@"<>,;:()[\]\\]+$/;
const GRANT_ID = /^[A-Za-z0-9_-]{1,64}$/;

export function normalizeEntry(text: unknown): string | null {
  if (typeof text !== "string") return null;
  const value = text.trim().toLowerCase();
  if (value.length < 4 || value.length > 320) return null;
  const at = value.indexOf("@");
  if (at < 0 || value.lastIndexOf("@") !== at) return null;
  if (!DOMAIN.test(value.slice(at + 1))) return null;
  const local = value.slice(0, at);
  if (local.length > 0 && !LOCAL.test(local)) return null;
  return value;
}

function normalizeEmail(text: unknown): string | null {
  const entry = normalizeEntry(text);
  return entry === null || entry.startsWith("@") ? null : entry;
}

function domainEntry(email: string): string {
  return email.slice(email.indexOf("@"));
}

export async function entryHash(entry: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(entry));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function isAllowed(kv: AllowKv, email: string): Promise<boolean> {
  const normal = normalizeEmail(email);
  if (normal === null) return false;
  for (const entry of [normal, domainEntry(normal)]) {
    if ((await kv.get(`${ALLOW_PREFIX}${await entryHash(entry)}`)) !== null) return true;
  }
  return false;
}

export async function recordGrant(kv: AllowKv, email: string, grantId: string): Promise<void> {
  const normal = normalizeEmail(email);
  if (normal === null) return;
  for (const entry of [normal, domainEntry(normal)]) {
    const key = `${ACCOUNT_PREFIX}${await entryHash(entry)}`;
    const ids = readIds(await kv.get(key)).filter((id) => id !== grantId);
    ids.push(grantId);
    await kv.put(key, JSON.stringify(ids.slice(-INDEX_MAX)));
  }
}

export async function addEntry(kv: AllowKv, entry: string, note: string, now: string): Promise<string> {
  const hash = await entryHash(entry);
  await kv.put(`${ALLOW_PREFIX}${hash}`, JSON.stringify({ note, added: now }));
  return hash;
}

export async function removeEntry(kv: AllowKv, entry: string): Promise<{ readonly hash: string; readonly revoked: number }> {
  const hash = await entryHash(entry);
  await kv.delete(`${ALLOW_PREFIX}${hash}`);
  const indexKey = `${ACCOUNT_PREFIX}${hash}`;
  const ids = readIds(await kv.get(indexKey));
  for (const id of ids) await revokeGrant(kv, id);
  await kv.delete(indexKey);
  return { hash, revoked: ids.length };
}

export async function revokeGrant(kv: AllowKv, grantId: string): Promise<void> {
  const key = `grant:${grantId}`;
  const grant = readRecord(await kv.get(key));
  await kv.delete(key);
  if (grant === null) return;
  const refreshHash = grant.refreshHash;
  const accessHash = grant.accessHash;
  if (typeof refreshHash === "string" && refreshHash.length > 0) await kv.delete(`refresh:${refreshHash}`);
  if (typeof accessHash === "string" && accessHash.length > 0) await kv.delete(`access:${accessHash}`);
}

function readIds(text: string | null): string[] {
  if (text === null) return [];
  try {
    const parsed: unknown = JSON.parse(text);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string" && GRANT_ID.test(id)) : [];
  } catch {
    return [];
  }
}

export function readRecord(text: string | null): Readonly<Record<string, unknown>> | null {
  if (text === null) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
