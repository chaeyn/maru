import type { MacServerStatus, MacServerStep } from '../../shared/mac-server'

type MacSetupRowState = 'waiting' | 'running' | 'done' | 'failed'

type MacSetupRow = {
  readonly step: MacServerStep
  readonly state: MacSetupRowState
  readonly reason: string | null
}

const ROW_OF: Record<MacServerStep, number> = { copy: 0, swap: 0, start: 1, connect: 2, join: 2 }

function current(status: MacServerStatus): number {
  switch (status.kind) {
    case 'working':
    case 'failed':
      return ROW_OF[status.step]
    case 'ready':
      return status.role === 'alone' ? 2 : 3
    default:
      return 0
  }
}

export function macSetupRows(status: MacServerStatus): MacSetupRow[] {
  const step = status.kind === 'working' || status.kind === 'failed' ? status.step : null
  const install: MacServerStep = step === 'swap' || status.kind === 'waiting' ? 'swap' : 'copy'
  const link: MacServerStep =
    step === 'join' || (status.kind === 'ready' && status.role !== 'main') ? 'join' : 'connect'
  const at = current(status)
  const steps: readonly MacServerStep[] = [install, 'start', link]
  return steps.map((row, index) => ({
    step: row,
    state:
      index < at
        ? 'done'
        : index > at || status.kind === 'ready'
          ? 'waiting'
          : status.kind === 'failed'
            ? 'failed'
            : 'running',
    reason: index === at && status.kind === 'failed' ? status.reason : null,
  }))
}
