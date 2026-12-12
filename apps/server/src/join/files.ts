import { createPrivateKey, generateKeyPairSync, type KeyObject } from "node:crypto";
import { chmod, readFile, rename, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { base64url, id, integer, nullable, object, parse, parseJson, reach, string, type Infer } from "@chaeyn/maru-protocol";
import { DaemonError, errorCode } from "../daemon/errors.js";
import { FILE_MODE } from "../daemon/paths.js";

export const JOIN_FILENAME = "join.json";
export const DEVICE_KEY_FILENAME = "device.key";

const joinRecord = object(
  {
    primary: string({ min: 1, max: 2048 }),
    device: id,
    publicKey: base64url,
    lastSeq: nullable(integer({ min: 0 })),
  },
  { reach },
);

export type JoinRecord = Infer<typeof joinRecord>;

export interface DeviceKey {
  readonly publicKey: string;
  readonly privateKey: KeyObject;
}

export function joinFile(root: string): string {
  return join(root, JOIN_FILENAME);
}

function deviceKeyFile(root: string): string {
  return join(root, DEVICE_KEY_FILENAME);
}

export async function readJoin(root: string): Promise<JoinRecord | null> {
  let text: string;
  try {
    text = await readFile(joinFile(root), "utf8");
  } catch (error) {
    if (errorCode(error) === "ENOENT") return null;
    throw error;
  }
  const json = parseJson(text);
  const parsed = json.ok ? parse(joinRecord, json.value) : null;
  if (parsed === null || !parsed.ok) throw new DaemonError("refused", `${JOIN_FILENAME} is not a valid join record`);
  return parsed.value;
}

export async function writeJoin(root: string, record: JoinRecord): Promise<void> {
  const target = joinFile(root);
  const temporary = `${target}.tmp`;
  await writeFile(temporary, `${JSON.stringify(record, null, 2)}\n`, { mode: FILE_MODE });
  await chmod(temporary, FILE_MODE);
  await rename(temporary, target);
}

export function newDeviceKey(): DeviceKey {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const jwk = publicKey.export({ format: "jwk" });
  if (typeof jwk.x !== "string") throw new DaemonError("internal", "the device key has no public part");
  return { publicKey: jwk.x, privateKey };
}

export async function writeDeviceKey(root: string, key: KeyObject): Promise<void> {
  const pem = key.export({ format: "pem", type: "pkcs8" });
  await writeFile(deviceKeyFile(root), pem, { mode: FILE_MODE, flag: "w" });
  await chmod(deviceKeyFile(root), FILE_MODE);
}

export async function readDeviceKey(root: string, publicKey: string): Promise<KeyObject> {
  let pem: string;
  try {
    pem = await readFile(deviceKeyFile(root), "utf8");
  } catch (error) {
    if (errorCode(error) === "ENOENT") throw new DaemonError("refused", `${DEVICE_KEY_FILENAME} is missing; join again from a new data directory`);
    throw error;
  }
  const key = createPrivateKey(pem);
  const jwk = key.export({ format: "jwk" });
  if (key.asymmetricKeyType !== "ed25519" || jwk.x !== publicKey) {
    throw new DaemonError("refused", `${DEVICE_KEY_FILENAME} does not match ${JOIN_FILENAME}`);
  }
  return key;
}

export async function fileExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if (errorCode(error) === "ENOENT") return false;
    throw error;
  }
}
