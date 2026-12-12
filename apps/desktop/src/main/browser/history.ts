import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import {
  BROWSER_HISTORY_MAX,
  BROWSER_INPUT_MAX,
  isHttpUrl,
  type BrowserHistoryEntry,
} from '../../shared/browser'

export type BrowserHistoryStore = {
  list(): Promise<BrowserHistoryEntry[]>
  record(url: string, title: string, now?: number): Promise<BrowserHistoryEntry[]>
  clear(): Promise<BrowserHistoryEntry[]>
}

type HistoryFile = {
  version: 1
  entries: BrowserHistoryEntry[]
}

export function createBrowserHistoryStore(file: string): BrowserHistoryStore {
  let cache: BrowserHistoryEntry[] | null = null

  async function read(): Promise<BrowserHistoryEntry[]> {
    if (cache) return cache
    const raw = await readFile(file, 'utf8').catch(() => null)
    if (raw === null) {
      cache = []
      return cache
    }
    try {
      const parsed = parseHistoryFile(JSON.parse(raw))
      if (typeof parsed === 'string') {
        console.error(`browser-history: ignoring ${file}: ${parsed}`)
        cache = []
        return cache
      }
      cache = parsed
      return cache
    } catch {
      console.error(`browser-history: ignoring ${file}: not JSON`)
      cache = []
      return cache
    }
  }

  async function write(entries: BrowserHistoryEntry[]): Promise<BrowserHistoryEntry[]> {
    await mkdir(dirname(file), { recursive: true, mode: 0o700 })
    const temp = `${file}.${process.pid}.tmp`
    const body: HistoryFile = { version: 1, entries }
    await writeFile(temp, `${JSON.stringify(body, null, 2)}\n`, { mode: 0o600 })
    await rename(temp, file)
    cache = entries
    return cache
  }

  return {
    list: read,
    async record(url, title, now = Date.now()) {
      if (!isHttpUrl(url)) return read()
      const safeTitle = title.trim().slice(0, BROWSER_INPUT_MAX)
      const current = await read()
      const existing = current.find((entry) => entry.url === url)
      const nextEntry: BrowserHistoryEntry = existing
        ? {
            url,
            title: safeTitle || existing.title,
            lastVisit: now,
            visitCount: existing.visitCount + 1,
          }
        : { url, title: safeTitle, lastVisit: now, visitCount: 1 }
      const without = current.filter((entry) => entry.url !== url)
      without.push(nextEntry)
      without.sort((a, b) => a.lastVisit - b.lastVisit)
      while (without.length > BROWSER_HISTORY_MAX) without.shift()
      return write(without)
    },
    async clear() {
      return write([])
    },
  }
}

function parseHistoryFile(raw: unknown): BrowserHistoryEntry[] | string {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return 'not an object'
  const { version, entries } = raw as { version?: unknown; entries?: unknown }
  if (version !== 1) return 'unsupported version'
  if (!Array.isArray(entries)) return 'entries must be an array'
  const out: BrowserHistoryEntry[] = []
  for (const item of entries) {
    const parsed = parseEntry(item)
    if (typeof parsed === 'string') return parsed
    out.push(parsed)
  }
  out.sort((a, b) => a.lastVisit - b.lastVisit)
  if (out.length > BROWSER_HISTORY_MAX) return out.slice(out.length - BROWSER_HISTORY_MAX)
  return out
}

function parseEntry(raw: unknown): BrowserHistoryEntry | string {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return 'entry not an object'
  const { url, title, lastVisit, visitCount } = raw as Record<string, unknown>
  if (typeof url !== 'string' || !isHttpUrl(url) || url.length > BROWSER_INPUT_MAX) {
    return 'invalid entry url'
  }
  if (typeof title !== 'string' || title.length > BROWSER_INPUT_MAX) return 'invalid entry title'
  if (typeof lastVisit !== 'number' || !Number.isFinite(lastVisit)) return 'invalid lastVisit'
  if (
    typeof visitCount !== 'number' ||
    !Number.isInteger(visitCount) ||
    visitCount < 1 ||
    visitCount > 1_000_000
  ) {
    return 'invalid visitCount'
  }
  return { url, title, lastVisit, visitCount }
}
