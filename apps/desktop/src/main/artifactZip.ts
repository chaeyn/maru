import { crc32 } from 'node:zlib'

const LOCAL = 0x04034b50
const CENTRAL = 0x02014b50
const EOCD = 0x06054b50
const FLAG_UTF8 = 0x0800
const VERSION = 20
const DOS_DATE = 0x0021

type ZipEntry = {
  readonly path: string
  readonly bytes: Uint8Array
}

export function zipStore(files: readonly ZipEntry[]): Uint8Array {
  const entries = files.map((file) => {
    assertZipPath(file.path)
    const name = new TextEncoder().encode(file.path)
    if (name.byteLength > 0xffff || file.bytes.byteLength > 0xffffffff) {
      throw new Error('A file is too large to save.')
    }
    return { name, bytes: file.bytes, crc: crc32(file.bytes) >>> 0 }
  })
  let localSize = 0
  let centralSize = 0
  for (const entry of entries) {
    localSize += 30 + entry.name.byteLength + entry.bytes.byteLength
    centralSize += 46 + entry.name.byteLength
  }
  const out = new Uint8Array(localSize + centralSize + 22)
  const view = new DataView(out.buffer)
  let offset = 0
  const locals: number[] = []
  for (const entry of entries) {
    locals.push(offset)
    offset = writeLocal(view, out, offset, entry)
  }
  const centralStart = offset
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index]
    if (!entry) continue
    offset = writeCentral(view, out, offset, entry, locals[index] ?? 0)
  }
  const centralBytes = offset - centralStart
  view.setUint32(offset, EOCD, true)
  view.setUint16(offset + 4, 0, true)
  view.setUint16(offset + 6, 0, true)
  view.setUint16(offset + 8, entries.length, true)
  view.setUint16(offset + 10, entries.length, true)
  view.setUint32(offset + 12, centralBytes, true)
  view.setUint32(offset + 16, centralStart, true)
  view.setUint16(offset + 20, 0, true)
  return out
}

function writeLocal(
  view: DataView,
  out: Uint8Array,
  offset: number,
  entry: { readonly name: Uint8Array; readonly bytes: Uint8Array; readonly crc: number },
): number {
  view.setUint32(offset, LOCAL, true)
  view.setUint16(offset + 4, VERSION, true)
  view.setUint16(offset + 6, FLAG_UTF8, true)
  view.setUint16(offset + 8, 0, true)
  view.setUint16(offset + 10, 0, true)
  view.setUint16(offset + 12, DOS_DATE, true)
  view.setUint32(offset + 14, entry.crc, true)
  view.setUint32(offset + 18, entry.bytes.byteLength, true)
  view.setUint32(offset + 22, entry.bytes.byteLength, true)
  view.setUint16(offset + 26, entry.name.byteLength, true)
  view.setUint16(offset + 28, 0, true)
  out.set(entry.name, offset + 30)
  out.set(entry.bytes, offset + 30 + entry.name.byteLength)
  return offset + 30 + entry.name.byteLength + entry.bytes.byteLength
}

function writeCentral(
  view: DataView,
  out: Uint8Array,
  offset: number,
  entry: { readonly name: Uint8Array; readonly bytes: Uint8Array; readonly crc: number },
  localOffset: number,
): number {
  view.setUint32(offset, CENTRAL, true)
  view.setUint16(offset + 4, VERSION, true)
  view.setUint16(offset + 6, VERSION, true)
  view.setUint16(offset + 8, FLAG_UTF8, true)
  view.setUint16(offset + 10, 0, true)
  view.setUint16(offset + 12, 0, true)
  view.setUint16(offset + 14, DOS_DATE, true)
  view.setUint32(offset + 16, entry.crc, true)
  view.setUint32(offset + 20, entry.bytes.byteLength, true)
  view.setUint32(offset + 24, entry.bytes.byteLength, true)
  view.setUint16(offset + 28, entry.name.byteLength, true)
  view.setUint16(offset + 30, 0, true)
  view.setUint16(offset + 32, 0, true)
  view.setUint16(offset + 34, 0, true)
  view.setUint16(offset + 36, 0, true)
  view.setUint32(offset + 38, 0, true)
  view.setUint32(offset + 42, localOffset, true)
  out.set(entry.name, offset + 46)
  return offset + 46 + entry.name.byteLength
}

function assertZipPath(path: string): void {
  if (path.length === 0 || path.startsWith('/') || path.includes('\\')) {
    throw new Error('A zip path must stay inside the folder.')
  }
  const parts = path.split('/')
  if (parts.some((part) => part.length === 0 || part === '.' || part === '..')) {
    throw new Error('A zip path must stay inside the folder.')
  }
  for (let index = 0; index < path.length; index += 1) {
    const code = path.charCodeAt(index)
    if (code <= 0x1f || code === 0x7f) throw new Error('A zip path must stay inside the folder.')
  }
}
