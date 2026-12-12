const text = new TextEncoder();

function owned(value: Uint8Array): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(value.byteLength);
  copy.set(value);
  return copy;
}

function utf8(value: string): Uint8Array<ArrayBuffer> {
  return owned(text.encode(value));
}

function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

export function randomId(bytes = 32): string {
  return base64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", utf8(value)));
  return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function sha256Base64url(value: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", utf8(value)));
  return base64url(digest);
}

export function equalText(left: string, right: string): boolean {
  const length = Math.max(left.length, right.length);
  let diff = left.length === right.length ? 0 : 1;
  for (let index = 0; index < length; index += 1) {
    const a = index < left.length ? left.charCodeAt(index) : 0;
    const b = index < right.length ? right.charCodeAt(index) : 0;
    diff |= a ^ b;
  }
  return diff === 0;
}

async function hmacHex(key: string, message: string): Promise<string> {
  const imported = await crypto.subtle.importKey("raw", utf8(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", imported, utf8(message)));
  return [...mac].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function signValue(key: string, name: string, payload: string): Promise<string> {
  const mac = await hmacHex(key, `${name}:${payload}`);
  return `${payload}.${mac}`;
}

export async function openValue(key: string, name: string, value: string): Promise<string | null> {
  const dot = value.lastIndexOf(".");
  if (dot <= 0) return null;
  const payload = value.slice(0, dot);
  const mac = value.slice(dot + 1);
  const expected = await hmacHex(key, `${name}:${payload}`);
  if (!equalText(expected, mac)) return null;
  return payload;
}

async function aesFromRaw(raw: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", owned(raw), "AES-GCM", true, ["encrypt", "decrypt"]);
}

export async function generatePropsKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
}

async function deriveWrapKey(token: string): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey("raw", utf8(token), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: utf8("maru-google-wrap"), info: utf8("props") },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

async function seal(key: CryptoKey, plain: Uint8Array): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, owned(plain)));
  const joined = new Uint8Array(iv.byteLength + cipher.byteLength);
  joined.set(iv, 0);
  joined.set(cipher, iv.byteLength);
  return base64url(joined);
}

async function open(key: CryptoKey, sealed: string): Promise<Uint8Array | null> {
  const bytes = base64urlDecode(sealed);
  if (bytes === null || bytes.byteLength <= 12) return null;
  const iv = owned(bytes.slice(0, 12));
  const cipher = owned(bytes.slice(12));
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, cipher));
  } catch {
    return null;
  }
}

function base64urlDecode(value: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) return null;
  const pad = value.length % 4 === 0 ? "" : "=".repeat(4 - (value.length % 4));
  const binary = atob(value.replaceAll("-", "+").replaceAll("_", "/") + pad);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

export async function encryptJson(key: CryptoKey, value: unknown): Promise<string> {
  return seal(key, utf8(JSON.stringify(value)));
}

export async function decryptJson(key: CryptoKey, sealed: string): Promise<unknown> {
  const plain = await open(key, sealed);
  if (plain === null) return null;
  try {
    return JSON.parse(new TextDecoder().decode(plain));
  } catch {
    return null;
  }
}

export async function sealForToken(token: string, value: unknown): Promise<string> {
  return seal(await deriveWrapKey(token), utf8(JSON.stringify(value)));
}

export async function openForToken(token: string, sealedValue: string): Promise<unknown> {
  const plain = await open(await deriveWrapKey(token), sealedValue);
  if (plain === null) return null;
  try {
    return JSON.parse(new TextDecoder().decode(plain));
  } catch {
    return null;
  }
}

export async function wrapPropsKey(token: string, key: CryptoKey): Promise<string> {
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", key));
  return seal(await deriveWrapKey(token), raw);
}

export async function unwrapPropsKey(token: string, wrapped: string): Promise<CryptoKey | null> {
  const raw = await open(await deriveWrapKey(token), wrapped);
  if (raw === null || raw.byteLength !== 32) return null;
  return aesFromRaw(raw);
}
