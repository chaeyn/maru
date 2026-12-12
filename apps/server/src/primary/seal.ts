import {
  createPrivateKey,
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
  type KeyObject,
} from "node:crypto";
import { DaemonError } from "../daemon/errors.js";
import {
  KEY_BYTES,
  SALT_BYTES,
  openSealed,
  sealBytes,
} from "../secrets/format.js";

const INFO = "maru-move-secrets-v1";

interface MoveKey {
  readonly publicKey: string;
  readonly privateKey: KeyObject;
}

export function newMoveKey(): MoveKey {
  const { publicKey, privateKey } = generateKeyPairSync("x25519");
  return { publicKey: rawPublic(publicKey), privateKey };
}

export function moveKeyToPem(key: KeyObject): string {
  return key.export({ format: "pem", type: "pkcs8" });
}

export function moveKeyFromPem(pem: string): MoveKey {
  const privateKey = createPrivateKey(pem);
  if (privateKey.asymmetricKeyType !== "x25519")
    throw new DaemonError("refused", "the move key is not an X25519 key");
  return { publicKey: rawPublic(createPublicKey(privateKey)), privateKey };
}

export function sealEntries(
  entries: ReadonlyMap<string, string>,
  targetKey: string,
  move: string,
): { readonly blob: Buffer; readonly publicKey: string } {
  const source = newMoveKey();
  const key = sharedKey(source.privateKey, targetKey, move);
  const payload = Buffer.from(
    JSON.stringify({ v: 1, entries: Object.fromEntries(entries) }),
    "utf8",
  );
  try {
    const blob = sealBytes(payload, key, "raw", randomBytes(SALT_BYTES), 0);
    return { blob, publicKey: source.publicKey };
  } finally {
    key.fill(0);
    payload.fill(0);
  }
}

export function openEntries(
  blob: Buffer,
  sourceKey: string,
  privateKey: KeyObject,
  move: string,
): Map<string, string> {
  const key = sharedKey(privateKey, sourceKey, move);
  let plaintext: Buffer;
  try {
    plaintext = openSealed(blob, key);
  } catch (error) {
    throw new DaemonError(
      "refused",
      "the sealed secrets do not open with this move's key",
      { cause: error },
    );
  } finally {
    key.fill(0);
  }
  try {
    return decodeEntries(plaintext);
  } finally {
    plaintext.fill(0);
  }
}

function sharedKey(privateKey: KeyObject, peer: string, move: string): Buffer {
  const secret = diffieHellman({ privateKey, publicKey: x25519Public(peer) });
  try {
    return Buffer.from(hkdfSync("sha256", secret, move, INFO, KEY_BYTES));
  } finally {
    secret.fill(0);
  }
}

function x25519Public(raw: string): KeyObject {
  try {
    return createPublicKey({
      key: { kty: "OKP", crv: "X25519", x: raw },
      format: "jwk",
    });
  } catch (error) {
    throw new DaemonError("refused", "the move key is not an X25519 key", {
      cause: error,
    });
  }
}

function rawPublic(key: KeyObject): string {
  const jwk = key.export({ format: "jwk" });
  if (typeof jwk.x !== "string")
    throw new DaemonError("internal", "the move key has no public part");
  return jwk.x;
}

function decodeEntries(plaintext: Buffer): Map<string, string> {
  const value = JSON.parse(plaintext.toString("utf8")) as unknown;
  const entries =
    typeof value === "object" && value !== null && "entries" in value
      ? value.entries
      : null;
  if (typeof entries !== "object" || entries === null)
    throw new DaemonError("refused", "the sealed secrets are malformed");
  const result = new Map<string, string>();
  for (const [id, secret] of Object.entries(entries)) {
    if (typeof secret !== "string")
      throw new DaemonError("refused", "the sealed secrets are malformed");
    result.set(id, secret);
  }
  return result;
}
