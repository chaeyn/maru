import { open, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { FeedbackLog } from '../../shared/feedback'

export const FEEDBACK_LOG_MINUTES = 30
export const FEEDBACK_LOG_LINES = 400
export const DAEMON_LOG_LINES = 200

const DAEMON_TAIL_BYTES = 256 * 1024
const STAMP = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)\s/

export type FeedbackLogFiles = {
  readonly mainDir: string
  readonly daemonFile: string
  readonly now: Date
  readonly redact: (text: string) => string
}

export function recentLines(text: string, now: Date, minutes: number, max: number): string[] {
  const since = now.getTime() - minutes * 60_000
  const kept: string[] = []
  let keep = false
  for (const line of text.split('\n')) {
    const stamp = STAMP.exec(line)?.[1]
    if (stamp !== undefined) keep = Date.parse(stamp) >= since
    if (keep && line !== '') kept.push(line)
  }
  return kept.slice(-max)
}

async function readText(path: string): Promise<string> {
  try {
    return await readFile(path, 'utf8')
  } catch {
    return ''
  }
}

async function tailText(path: string, bytes: number): Promise<string> {
  let handle
  try {
    handle = await open(path, 'r')
  } catch {
    return ''
  }
  try {
    const { size } = await handle.stat()
    const start = Math.max(0, size - bytes)
    const buffer = Buffer.alloc(size - start)
    await handle.read(buffer, 0, buffer.length, start)
    const text = buffer.toString('utf8')
    return start === 0 ? text : text.slice(text.indexOf('\n') + 1)
  } finally {
    await handle.close()
  }
}

export async function readFeedbackLogs(files: FeedbackLogFiles): Promise<FeedbackLog[]> {
  const [rotated, current, daemon] = await Promise.all([
    readText(join(files.mainDir, 'main.1.log')),
    readText(join(files.mainDir, 'main.log')),
    tailText(files.daemonFile, DAEMON_TAIL_BYTES),
  ])
  const main = recentLines(
    `${rotated}\n${current}`,
    files.now,
    FEEDBACK_LOG_MINUTES,
    FEEDBACK_LOG_LINES,
  )
  const daemonLines = daemon
    .split('\n')
    .filter((line) => line !== '')
    .slice(-DAEMON_LOG_LINES)
  const logs: FeedbackLog[] = []
  if (main.length > 0) logs.push({ name: 'main.log', text: files.redact(main.join('\n')) })
  if (daemonLines.length > 0)
    logs.push({ name: 'daemon.log', text: files.redact(daemonLines.join('\n')) })
  return logs
}
