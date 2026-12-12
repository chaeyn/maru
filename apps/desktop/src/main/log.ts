import { appendFileSync, mkdirSync, readFileSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'

type Level = 'INFO' | 'WARN' | 'ERROR'

export type MainLog = {
  readonly dir: string
  readonly file: string
  info(scope: string, message: string): void
  warn(scope: string, message: string, error?: unknown): void
  error(scope: string, message: string, error?: unknown): void
  tail(count: number): string[]
}

type MainLogOptions = {
  dir: string
  secrets: () => readonly (string | undefined)[]
  maxBytes?: number
  now?: () => Date
}

const DEFAULT_MAX_BYTES = 512 * 1024
const MIN_SECRET_LENGTH = 6

const CREDENTIAL_PATTERNS: readonly RegExp[] = [
  /(cf-access-client-(?:id|secret)|authorization|cookie|x-api-key)("?\s*[:=]\s*"?)(?:bearer\s+)?[^\s",}]+/gi,
  /\b(token|secret|password|privateKeyPem)("?\s*[:=]\s*"?)[^\s",}]+/gi,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
]

export function redact(text: string, secrets: readonly (string | undefined)[]): string {
  let out = text
  for (const secret of secrets) {
    if (secret && secret.length >= MIN_SECRET_LENGTH) out = out.split(secret).join('<redacted>')
  }
  for (const pattern of CREDENTIAL_PATTERNS) {
    out = out.replace(pattern, (match, name?: string, sep?: string) =>
      name === undefined || sep === undefined ? '<redacted>' : `${name}${sep}<redacted>`,
    )
  }
  return out
}

function errorText(error: unknown): string {
  if (error instanceof Error) {
    const code = (error as { code?: unknown }).code
    return typeof code === 'string' && !error.message.includes(code)
      ? `${error.message} (${code})`
      : error.message
  }
  return String(error)
}

export function createMainLog({
  dir,
  secrets,
  maxBytes = DEFAULT_MAX_BYTES,
  now = () => new Date(),
}: MainLogOptions): MainLog {
  const file = join(dir, 'main.log')
  let ready = false

  const write = (level: Level, scope: string, message: string, error?: unknown) => {
    const text = error === undefined ? message : `${message}: ${errorText(error)}`
    const line = `${now().toISOString()} ${level.padEnd(5)} [${scope}] ${redact(text, secrets())}\n`
    try {
      if (!ready) {
        mkdirSync(dir, { recursive: true, mode: 0o700 })
        ready = true
      }
      let size = 0
      try {
        size = statSync(file).size
      } catch {
        size = 0
      }
      if (size > 0 && size + line.length > maxBytes) renameSync(file, join(dir, 'main.1.log'))
      appendFileSync(file, line, { mode: 0o600 })
    } catch {} // oxlint-disable-line no-empty
  }

  return {
    dir,
    file,
    info: (scope, message) => write('INFO', scope, message),
    warn: (scope, message, error) => write('WARN', scope, message, error),
    error: (scope, message, error) => write('ERROR', scope, message, error),
    tail(count) {
      try {
        return readFileSync(file, 'utf8').trimEnd().split('\n').slice(-count)
      } catch {
        return []
      }
    },
  }
}
