import type { BrowserWindow, IpcMain } from 'electron'
import { join } from 'node:path'
import { DISCORD_APPLICATION_ID, discordPresenceAvailable } from './application'
import { createDiscordClient } from './client'
import { registerDiscordPresenceIpc } from './ipc'
import { discordIpcPaths } from './paths'
import { createDiscordPresence, type TurnSignal } from './presence'
import { createDiscordPresenceSettingsStore } from './settings'
import { connectIpcSocket } from './transport'

type DiscordPresenceService = {
  noteRun(run: TurnSignal): void
  stop(): void
}

export async function startDiscordPresence(deps: {
  userData: string
  ipc: IpcMain
  getWindow: () => BrowserWindow | null
  log: (message: string) => void
}): Promise<DiscordPresenceService> {
  const store = createDiscordPresenceSettingsStore(
    join(deps.userData, 'discord-presence.json'),
    deps.log,
  )
  await store.load()
  const openedAt = Date.now()
  const client = createDiscordClient({
    applicationId: DISCORD_APPLICATION_ID,
    paths: discordIpcPaths(process.platform),
    connect: connectIpcSocket,
    pid: process.pid,
    openedAt,
    now: () => Date.now(),
    schedule: (fn, ms) => {
      const timer = setTimeout(fn, ms)
      return { cancel: () => clearTimeout(timer) }
    },
    log: deps.log,
  })
  const presence = createDiscordPresence(client)
  client.setEnabled(store.current().enabled)
  const stopIpc = registerDiscordPresenceIpc({
    ipc: deps.ipc,
    store,
    getWindow: deps.getWindow,
    available: discordPresenceAvailable(),
    setEnabled: (enabled) => client.setEnabled(enabled),
  })
  return {
    noteRun: (run) => presence.noteRun(run),
    stop() {
      presence.stop()
      stopIpc()
    },
  }
}
