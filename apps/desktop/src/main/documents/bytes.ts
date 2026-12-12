export function encodeBase64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64url')
}

export function decodeBase64Url(value: string): Uint8Array {
  return new Uint8Array(Buffer.from(value, 'base64url'))
}

const CACHE_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/

export function isCacheId(value: string): boolean {
  return value !== '.' && value !== '..' && CACHE_ID.test(value)
}

export function asBytes(value: unknown): Uint8Array | null {
  if (value instanceof Uint8Array) return new Uint8Array(value)
  if (value instanceof ArrayBuffer) return new Uint8Array(value)
  return null
}
