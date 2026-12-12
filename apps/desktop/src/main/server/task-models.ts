import { randomUUID } from 'node:crypto'
import type {
  Account,
  ChainEntry,
  EventFrame,
  ModelList,
  TaskModels,
  TaskPatch,
} from '@chaeyn/maru-protocol'
import { displayModelName } from '../../shared/chat-default'
import {
  emptyTaskModels,
  taskProviderIcon,
  type TaskModelChoice,
  type TaskModelsResult,
  type TaskModelsSnapshot,
  type TaskModelsView,
} from '../../shared/task-models'
import type { ServerSettingsSource } from './settings'

export type TaskModelsService = {
  snapshot(): TaskModelsSnapshot
  update(patch: TaskPatch): Promise<TaskModelsResult>
  updateImage(image: ChainEntry | null): Promise<TaskModelsResult>
  onChange(listener: (snapshot: TaskModelsSnapshot) => void): () => void
  stop(): void
}

type TaskModelsServiceDeps = {
  source: ServerSettingsSource
  newId?: () => string
  log?: (message: string) => void
}

type Cache = {
  tasks: TaskModels
  accounts: Map<string, Account>
  lists: Map<string, ModelList>
  loaded: boolean
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function choicesOf(cache: Cache): TaskModelChoice[] {
  const choices: TaskModelChoice[] = []
  for (const account of cache.accounts.values()) {
    const list = cache.lists.get(account.id)
    if (!list) continue
    for (const model of list.models) {
      choices.push({
        account: account.id,
        model: model.id,
        name: displayModelName(model.name ?? model.label ?? model.id),
        efforts: [...model.efforts],
        images: model.images,
        icon: taskProviderIcon(account),
        accountLabel: account.label,
        ...(model.status === undefined ? {} : { status: model.status }),
        ...(model.isNew === true ? { isNew: true } : {}),
      })
    }
  }
  choices.sort(
    (left, right) =>
      left.accountLabel.localeCompare(right.accountLabel) ||
      left.name.localeCompare(right.name) ||
      left.model.localeCompare(right.model),
  )
  return choices
}

function viewOf(cache: Cache): TaskModelsView {
  return {
    tasks: cache.tasks,
    choices: choicesOf(cache),
    accounts: [...cache.accounts.keys()].sort(),
  }
}

export function createTaskModelsService(deps: TaskModelsServiceDeps): TaskModelsService {
  const { source } = deps
  const newKey = deps.newId ?? randomUUID
  const listeners = new Set<(snapshot: TaskModelsSnapshot) => void>()
  const cache: Cache = {
    tasks: emptyTaskModels(),
    accounts: new Map(),
    lists: new Map(),
    loaded: false,
  }
  let error: string | null = null
  let loading = false
  let generation = 0

  const snapshot = (): TaskModelsSnapshot => {
    if (source.url() === null) return { state: 'off' }
    const view = cache.loaded ? viewOf(cache) : null
    if (!source.isConnected()) return { state: 'offline', view }
    if (cache.loaded) return { state: 'ready', view: viewOf(cache) }
    if (error !== null && !loading) return { state: 'failed', error }
    return { state: 'loading' }
  }

  let last = JSON.stringify(snapshot())

  const emit = () => {
    const next = snapshot()
    const text = JSON.stringify(next)
    if (text === last) return
    last = text
    for (const listener of listeners) listener(next)
  }

  const applySettings = (tasks: TaskModels | undefined) => {
    if (tasks) cache.tasks = tasks
  }

  const hydrate = async () => {
    generation += 1
    const run = generation
    loading = true
    emit()
    try {
      const [settings, models, accounts] = await Promise.all([
        source.call('settings.get', {}),
        source.call('model.list', {}),
        source.call('account.list', {}),
      ])
      if (run !== generation) return
      loading = false
      cache.loaded = true
      cache.tasks = settings.tasks ?? emptyTaskModels()
      cache.accounts = new Map(accounts.accounts.map((account) => [account.id, account]))
      cache.lists = new Map(models.accounts.map((list) => [list.account, list]))
      error = null
      emit()
    } catch (failure) {
      if (run !== generation) return
      loading = false
      error = errorText(failure)
      deps.log?.(`task models failed: ${error}`)
      emit()
    }
  }

  let connected = false

  const handleStatus = () => {
    if (source.url() === null) {
      generation += 1
      cache.loaded = false
      cache.tasks = emptyTaskModels()
      cache.accounts.clear()
      cache.lists.clear()
      error = null
      connected = false
      emit()
      return
    }
    const now = source.isConnected()
    if (now && !connected) void hydrate()
    connected = now
    emit()
  }

  const handleEvent = (frame: EventFrame) => {
    if (frame.event === 'settings') {
      applySettings(frame.data.tasks)
      emit()
      return
    }
    if (frame.event === 'model') {
      cache.lists.set(frame.data.account, frame.data)
      emit()
      return
    }
    if (frame.event === 'account') {
      if (frame.data.change === 'upsert')
        cache.accounts.set(frame.data.account.id, frame.data.account)
      else {
        cache.accounts.delete(frame.data.id)
        cache.lists.delete(frame.data.id)
      }
      emit()
      return
    }
    if (frame.event === 'reset' && source.isConnected()) void hydrate()
  }

  const offEvent = source.onEvent(handleEvent)
  const offStatus = source.onStatusChange(handleStatus)
  handleStatus()

  const unavailable = (): TaskModelsResult | null =>
    source.isConnected() ? null : { ok: false, error: 'Maru Server is not connected.' }

  const write = async (run: () => Promise<{ tasks?: TaskModels }>): Promise<TaskModelsResult> => {
    const offline = unavailable()
    if (offline) return offline
    try {
      const settings = await run()
      applySettings(settings.tasks)
      emit()
      return { ok: true }
    } catch (failure) {
      return { ok: false, error: errorText(failure) }
    }
  }

  return {
    snapshot,
    update: (patch) => write(() => source.call('settings.update', { key: newKey(), task: patch })),
    updateImage: (image) => write(() => source.call('settings.update', { key: newKey(), image })),
    onChange(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    stop() {
      generation += 1
      offEvent()
      offStatus()
      listeners.clear()
    },
  }
}
