import type { MainLog } from '../log'

export type ConsoleDetails = {
  readonly level: 'info' | 'warning' | 'error' | 'debug'
  readonly message: string
  readonly sourceId: string
  readonly lineNumber: number
}

export function logRendererConsole(
  log: Pick<MainLog, 'warn' | 'error'>,
  details: ConsoleDetails,
): void {
  const source = details.sourceId.split('/').pop() ?? ''
  const text = source
    ? `${details.message} (${source}:${String(details.lineNumber)})`
    : details.message
  if (details.level === 'warning') log.warn('renderer', text)
  if (details.level === 'error') log.error('renderer', text)
}
