import { open, readFile, rm, type FileHandle } from 'node:fs/promises'

const MAX_RECORD = 2_000_000

async function writeAll(handle: FileHandle, bytes: Uint8Array): Promise<void> {
  let offset = 0
  while (offset < bytes.byteLength) {
    const { bytesWritten } = await handle.write(bytes.subarray(offset))
    if (bytesWritten <= 0) throw new Error('Could not write the documents cache.')
    offset += bytesWritten
  }
}

function decodePendingLog(bytes: Uint8Array): Uint8Array[] {
  const view = Buffer.from(bytes)
  const updates: Uint8Array[] = []
  let offset = 0
  while (offset + 4 <= view.length) {
    const length = view.readUInt32BE(offset)
    const end = offset + 4 + length
    if (length === 0 || length > MAX_RECORD || end > view.length) break
    updates.push(new Uint8Array(view.subarray(offset + 4, end)))
    offset = end
  }
  return updates
}

export function encodePendingLog(updates: readonly Uint8Array[]): Uint8Array {
  const parts: Buffer[] = []
  for (const update of updates) {
    const header = Buffer.alloc(4)
    header.writeUInt32BE(update.byteLength)
    parts.push(header, Buffer.from(update))
  }
  return parts.length === 0 ? new Uint8Array() : new Uint8Array(Buffer.concat(parts))
}

export async function readPendingLog(path: string): Promise<Uint8Array[]> {
  const bytes = await readFile(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null
    throw error
  })
  if (bytes === null) return []
  return decodePendingLog(bytes)
}

export async function appendPendingLog(path: string, update: Uint8Array): Promise<void> {
  const header = Buffer.alloc(4)
  header.writeUInt32BE(update.byteLength)
  const payload = new Uint8Array(Buffer.concat([header, Buffer.from(update)]))
  const handle = await open(path, 'a')
  try {
    await writeAll(handle, payload)
    await handle.sync()
  } finally {
    await handle.close()
  }
}

export async function removePendingLog(path: string): Promise<void> {
  await rm(path, { force: true })
}
