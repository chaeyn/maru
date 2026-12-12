import { createHash, createPublicKey, generateKeyPairSync, sign } from 'node:crypto'
import type { SecretBox, SettingsFile } from './config'

export type DeviceRegistry = {
  readonly deviceId: string
  readonly persistent: boolean
  readonly unsavedReason: string | null
  readonly publicKey: string
  sign(text: string): string
}

type DeviceRegistryDeps = {
  file: SettingsFile
  secrets: SecretBox
  log?: (message: string) => void
  now?: () => number
}

type DeviceIdentity = { deviceId: string; publicKeyPem: string; privateKeyPem: string }

type StoredDevice = {
  version: 1
  deviceId: string
  publicKeyPem: string
  sealedPrivateKey: string
  createdAtMs: number
  tokens: Record<string, never>
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function rawPublicKey(publicKeyPem: string): string {
  const jwk = createPublicKey(publicKeyPem).export({ format: 'jwk' })
  if (typeof jwk.x !== 'string') throw new Error('not an Ed25519 public key')
  return jwk.x
}

function deviceIdOf(publicKeyPem: string): string {
  return createHash('sha256')
    .update(Buffer.from(rawPublicKey(publicKeyPem), 'base64url'))
    .digest('hex')
}

function createIdentity(): DeviceIdentity {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' })
  const privateKeyPem = privateKey.export({ type: 'pkcs8', format: 'pem' })
  return { deviceId: deviceIdOf(publicKeyPem), publicKeyPem, privateKeyPem }
}

function parseStoredDevice(value: unknown): Omit<StoredDevice, 'tokens'> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  if (
    record.version !== 1 ||
    typeof record.deviceId !== 'string' ||
    typeof record.publicKeyPem !== 'string' ||
    typeof record.sealedPrivateKey !== 'string'
  ) {
    return null
  }
  return {
    version: 1,
    deviceId: record.deviceId,
    publicKeyPem: record.publicKeyPem,
    sealedPrivateKey: record.sealedPrivateKey,
    createdAtMs: typeof record.createdAtMs === 'number' ? record.createdAtMs : 0,
  }
}

async function restore(deps: DeviceRegistryDeps): Promise<DeviceIdentity | null> {
  const text = deps.file.read()
  if (text === null) return null
  try {
    const stored = parseStoredDevice(JSON.parse(text))
    if (!stored || deviceIdOf(stored.publicKeyPem) !== stored.deviceId) {
      throw new Error('the file does not hold a valid device identity')
    }
    const { result: privateKeyPem } = await deps.secrets.decryptStringAsync(
      Buffer.from(stored.sealedPrivateKey, 'base64'),
    )
    return { deviceId: stored.deviceId, publicKeyPem: stored.publicKeyPem, privateKeyPem }
  } catch (error) {
    deps.log?.(
      `the saved device identity could not be read (${messageOf(error)}), so Maru created a new one; pair it with Maru Server again`,
    )
    return null
  }
}

function registry(identity: DeviceIdentity, unsavedReason: string | null): DeviceRegistry {
  return {
    deviceId: identity.deviceId,
    persistent: unsavedReason === null,
    unsavedReason,
    publicKey: rawPublicKey(identity.publicKeyPem),
    sign: (text) =>
      sign(null, Buffer.from(text, 'utf8'), identity.privateKeyPem).toString('base64url'),
  }
}

export async function loadDeviceRegistry(deps: DeviceRegistryDeps): Promise<DeviceRegistry> {
  const available = await deps.secrets
    .isAsyncEncryptionAvailable()
    .then((ok) => (ok ? null : 'secure storage is unavailable'))
    .catch((error: unknown) => messageOf(error))
  if (available !== null) {
    deps.log?.(
      `${available}, so this device identity lasts until Maru quits and Maru Server asks to pair it again next time`,
    )
    return registry(createIdentity(), available)
  }
  const restored = await restore(deps)
  if (restored) return registry(restored, null)

  const identity = createIdentity()
  try {
    const stored: StoredDevice = {
      version: 1,
      deviceId: identity.deviceId,
      publicKeyPem: identity.publicKeyPem,
      sealedPrivateKey: (await deps.secrets.encryptStringAsync(identity.privateKeyPem)).toString(
        'base64',
      ),
      createdAtMs: (deps.now ?? Date.now)(),
      tokens: {},
    }
    deps.file.write(`${JSON.stringify(stored, null, 2)}\n`)
    return registry(identity, null)
  } catch (error) {
    const reason = `the device identity could not be saved: ${messageOf(error)}`
    deps.log?.(`${reason}, so it lasts until Maru quits`)
    return registry(identity, reason)
  }
}
