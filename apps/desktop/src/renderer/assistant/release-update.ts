import {
  hasActiveAgentWork,
  type UpdateRestart,
  type UpdateStatus,
  type UpdaterSnapshot,
} from '../../shared/updater'
import type { AssistantState } from './store'
import { t } from '../i18n'

export function assistantWorkRunning(state: AssistantState): boolean {
  return (
    Object.values(state.runs).some((run) => run.state === 'running') ||
    Object.values(state.subagents).some((subagent) => subagent.state === 'running') ||
    state.index.sessions.some((session) => session.running)
  )
}

export function releaseText(text: string, fallback: string): string {
  const trimmed = text.trim()
  return trimmed.length > 0 ? text : fallback
}

const TERMINAL: ReadonlySet<UpdateStatus['kind']> = new Set([
  'ready',
  'error',
  'not-available',
  'disabled',
])

type ReleaseInstall =
  | { readonly kind: 'started' }
  | { readonly kind: 'confirm' }
  | { readonly kind: 'failed'; readonly message: string }

export async function installReadyUpdate(input: {
  get: () => Promise<UpdaterSnapshot>
  check: () => Promise<UpdaterSnapshot>
  restart: () => Promise<UpdateRestart>
  onChange: (listener: (snapshot: UpdaterSnapshot) => void) => () => void
  assistantRunning: boolean
  workspaceRunning: () => Promise<boolean>
  confirmed?: boolean
}): Promise<ReleaseInstall> {
  let snapshot = await input.get()
  if (snapshot.status.kind !== 'ready') snapshot = await input.check()
  if (!TERMINAL.has(snapshot.status.kind)) snapshot = await waitForTerminal(input)
  if (snapshot.status.kind === 'error') return { kind: 'failed', message: snapshot.status.message }
  if (snapshot.status.kind !== 'ready') {
    return { kind: 'failed', message: t('sidebar.update.notReady') }
  }
  if (!input.confirmed) {
    const workspaceRunsRunning = await input.workspaceRunning().catch(() => false)
    if (
      hasActiveAgentWork({
        assistantRunsRunning: input.assistantRunning,
        workspaceRunsRunning,
      })
    ) {
      return { kind: 'confirm' }
    }
  }
  const outcome = await input.restart()
  if (!outcome.ok) return { kind: 'failed', message: outcome.message }
  return { kind: 'started' }
}

function waitForTerminal(input: {
  get: () => Promise<UpdaterSnapshot>
  onChange: (listener: (snapshot: UpdaterSnapshot) => void) => () => void
}): Promise<UpdaterSnapshot> {
  return new Promise((resolve) => {
    let stop = () => {}
    const finish = (snapshot: UpdaterSnapshot) => {
      if (!TERMINAL.has(snapshot.status.kind)) return
      stop()
      resolve(snapshot)
    }
    stop = input.onChange(finish)
    void input.get().then(finish)
  })
}
