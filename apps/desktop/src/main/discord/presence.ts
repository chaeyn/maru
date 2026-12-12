import type { DiscordClient } from './client'

export type TurnSignal = {
  runId: string
  state: string
}

type DiscordPresence = {
  noteRun(run: TurnSignal): void
  stop(): void
}

export function createDiscordPresence(
  client: Pick<DiscordClient, 'setWorking' | 'stop'>,
): DiscordPresence {
  const running = new Set<string>()
  let working = false
  return {
    noteRun(run) {
      if (run.runId === '') return
      if (run.state === 'running') running.add(run.runId)
      else running.delete(run.runId)
      const next = running.size > 0
      if (next === working) return
      working = next
      client.setWorking(next)
    },
    stop() {
      client.stop()
    },
  }
}
