import { randomUUID } from 'node:crypto'
import type {
  Account,
  Bot,
  ChainEntry,
  Conversation,
  MethodName,
  ModelList,
  Params,
  Result,
} from '@chaeyn/maru-protocol'
import { mainSessionKey } from '../../shared/assistant'
import { displayModelName } from '../../shared/chat-default'
import {
  NO_NEW_BOT_MODELS,
  type ModelChain,
  type NewBotModels,
  type SaveModelChainInput,
  type SaveModelChainResult,
} from '../../shared/model-chains'
import type {
  Choice,
  ControlsTarget,
  ControlsView,
  ModelOption,
  PatchResult,
  SessionSettings,
  SettingsPatch,
} from '../../shared/session-settings'
import {
  accountKindLabel,
  accountKindOrder,
  providerLabelOf,
  providerOfAccount,
} from '../../shared/subscriptions'
import { teamSessionKey } from '../../shared/teams'
import type { ServerRoster } from './client'

type ServerControlsDeps = {
  call<M extends MethodName>(method: M, params: Params<M>): Promise<Result<M>>
  roster(): ServerRoster
  newId?: () => string
}

export type ServerControls = {
  controls(target: ControlsTarget): Promise<ControlsView>
  patch(sessionKey: string, patch: SettingsPatch): Promise<PatchResult>
  chains(): ModelChain[]
  newBotModels(): Promise<NewBotModels>
  saveChain(input: SaveModelChainInput): Promise<SaveModelChainResult>
}

const READY_STATUSES = new Set<Account['status']>(['ok', 'unknown', 'signed-in'])

const STATUS_TEXT: Partial<Record<Account['status'], string>> = {
  'needs-sign-in': 'needs sign-in',
  'signed-out': 'signed out',
  unusable: 'cannot be used',
  'plan-sharing-not-granted': 'plan sharing is not granted',
  'usage-limit-reached': 'usage limit reached',
}

function modelRef(entry: ChainEntry | null): string | null {
  return entry ? `${entry.account}/${entry.model}` : null
}

export function parseModelRef(ref: string): ChainEntry | null {
  const slash = ref.indexOf('/')
  if (slash <= 0 || slash === ref.length - 1) return null
  return { account: ref.slice(0, slash), model: ref.slice(slash + 1) }
}

function levels(efforts: readonly string[]): Choice[] {
  return efforts.map((id) => ({ id, label: id }))
}

function unavailable(account: Account | undefined): string | null {
  if (!account) return 'This account is not on Maru Server.'
  if (READY_STATUSES.has(account.status)) return null
  return `${account.label}: ${STATUS_TEXT[account.status] ?? account.status}`
}

function listNotes(lists: readonly ModelList[], accounts: ReadonlyMap<string, Account>) {
  const name = (list: ModelList) => accounts.get(list.account)?.label ?? list.account
  const failed = lists.filter((list) => list.state === 'failed')
  const usable = lists.filter((list) => list.state !== 'failed' || list.models.length > 0)
  const errors = failed.map((list) => `${name(list)}: ${list.error}`)
  if (lists.length === 0) {
    return {
      modelsError: 'No model accounts on Maru Server. Add one in Settings → Account.',
      modelsNotice: null,
    }
  }
  if (usable.length === 0) return { modelsError: errors.join(' '), modelsNotice: null }
  const notes = [
    ...errors.map((error) => `Couldn’t load ${error}`),
    ...lists.flatMap((list) =>
      list.state === 'stale' ? [`${name(list)} may be out of date: ${list.reason}`] : [],
    ),
    ...lists.flatMap((list) =>
      list.state === 'refreshing' ? [`Updating the ${name(list)} list…`] : [],
    ),
  ]
  return { modelsError: null, modelsNotice: notes.length > 0 ? notes.join(' ') : null }
}

function serverControlsView(input: {
  bot: Bot
  conversation: Conversation | null
  lists: readonly ModelList[]
  accounts: readonly Account[]
}): ControlsView {
  const accounts = new Map(input.accounts.map((account) => [account.id, account]))
  const existing = input.lists.filter((list) => accounts.has(list.account))
  const named = existing.filter((list) => list.models.length > 0).length > 1
  const ordered = existing
    .map((list, index) => ({ list, index, account: accounts.get(list.account) as Account }))
    .sort((a, b) => accountKindOrder(a.account) - accountKindOrder(b.account) || a.index - b.index)
  const models: ModelOption[] = ordered.flatMap(({ list, account }) => {
    const group =
      account.label !== providerLabelOf(account)
        ? `${accountKindLabel(account)} · ${account.label}`
        : account.label
    const provider = providerOfAccount(account)
    const catalog = account.kind === 'chatgpt' ? list.models.toReversed() : list.models
    return catalog.map((model) => {
      const readable = displayModelName(model.name ?? model.label ?? model.id)
      return {
        ref: `${list.account}/${model.id}`,
        name: named ? `${readable} · ${account.label}` : readable,
        unavailable: unavailable(account),
        thinkingLevels: levels(model.efforts),
        thinkingDefault: null,
        group,
        ...(provider ? { provider } : {}),
        account: account.label,
        short: readable,
        ...(model.status === undefined ? {} : { status: model.status }),
        ...(model.isNew === true ? { isNew: true } : {}),
      }
    })
  })
  const primary = modelRef(input.bot.chain[0] ?? null)
  const settings: SessionSettings = {
    model: modelRef(input.conversation?.model ?? null),
    thinkingLevel: input.conversation?.effort ?? null,
    permissionMode: input.conversation?.permission ?? null,
  }
  return {
    models,
    settings,
    defaults: {
      model: primary,
      thinkingLevel: input.bot.effort,
      thinkingLevels: models.find((option) => option.ref === primary)?.thinkingLevels ?? [],
      permissionMode: input.bot.permission,
    },
    ...listNotes(existing, accounts),
  }
}

const BLANK_BOT: Bot = {
  id: 'new-bot',
  name: 'New bot',
  appearance: {},
  orchestrator: false,
  chain: [],
  effort: null,
  permission: null,
  allowlist: [],
  device: null,
  createdAt: new Date(0).toISOString(),
}

export function newBotModels(models: readonly ModelOption[], bots: readonly Bot[]): NewBotModels {
  const usable = models.filter((option) => option.unavailable === null)
  const inUse = [...bots]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((bot) => modelRef(bot.chain[0] ?? null))
    .find((ref) => ref !== null && usable.some((option) => option.ref === ref))
  return {
    options: models.map(({ ref, name, group, unavailable }) => ({
      ref,
      name,
      ...(group === undefined ? {} : { group }),
      unavailable,
    })),
    suggested: inUse ?? (usable.length === 1 ? (usable[0]?.ref ?? null) : null),
  }
}

function serverChain(bot: Bot): ModelChain {
  const [primary, ...fallbacks] = bot.chain
  return {
    agentId: bot.id,
    name: bot.name,
    primary: modelRef(primary ?? null),
    fallbacks: fallbacks.map((entry) => `${entry.account}/${entry.model}`),
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function createServerControls(deps: ServerControlsDeps): ServerControls {
  const newId = deps.newId ?? randomUUID

  const keyOf = (conversation: Conversation): string | null => {
    if (conversation.kind === 'main') return mainSessionKey(conversation.bot)
    if (conversation.kind === 'team') return teamSessionKey(conversation.bot, conversation.id)
    return null
  }
  const conversationOf = (sessionKey: string): Conversation | null =>
    deps.roster().conversations.find((conversation) => keyOf(conversation) === sessionKey) ?? null
  const botOf = (id: string): Bot => {
    const bot = deps.roster().bots.find((candidate) => candidate.id === id)
    if (!bot) throw new Error('This bot is not on the Maru Server.')
    return bot
  }

  const view = async (bot: Bot, conversation: Conversation | null, refresh = false) => {
    if (refresh) await deps.call('model.refresh', { key: newId() })
    const [lists, accounts] = await Promise.all([
      deps.call('model.list', {}),
      deps.call('account.list', {}),
    ])
    return serverControlsView({
      bot,
      conversation,
      lists: lists.accounts,
      accounts: accounts.accounts,
    })
  }

  return {
    controls(target) {
      if (target.agentId === null) return view(BLANK_BOT, null, target.refresh === true)
      const bot = botOf(target.agentId)
      const conversation = conversationOf(target.sessionKey ?? mainSessionKey(bot.id))
      return view(bot, conversation, target.refresh === true)
    },
    chains: () => deps.roster().bots.map(serverChain),
    async newBotModels() {
      try {
        const { models } = await view(BLANK_BOT, null)
        return newBotModels(models, deps.roster().bots)
      } catch {
        return NO_NEW_BOT_MODELS
      }
    },
    async saveChain(input) {
      const chain = [input.primary, ...input.fallbacks].map(parseModelRef)
      if (chain.some((entry) => entry === null)) {
        return { ok: false, error: 'Each model must be an account/model reference' }
      }
      try {
        await deps.call('bot.update', {
          id: input.agentId,
          key: newId(),
          chain: chain.flatMap((entry) => (entry ? [entry] : [])),
          ...(input.effort === undefined ? {} : { effort: input.effort }),
        })
        return { ok: true }
      } catch (error) {
        return { ok: false, error: errorText(error) }
      }
    },
    async patch(sessionKey, patch) {
      const conversation = conversationOf(sessionKey)
      if (!conversation) return { ok: false, error: 'This chat is not on the Maru Server.' }
      const model =
        patch.model === undefined ? undefined : patch.model ? parseModelRef(patch.model) : null
      if (patch.model && !model) return { ok: false, error: 'Choose a model from the list.' }
      try {
        const updated = await deps.call('conversation.settings', {
          conversation: conversation.id,
          key: newId(),
          ...(model === undefined ? {} : { model }),
          ...(patch.thinkingLevel === undefined ? {} : { effort: patch.thinkingLevel }),
          ...(patch.permissionMode === undefined ? {} : { permission: patch.permissionMode }),
          ...(patch.permissionMode === 'full' ? { confirm: 'full-access' as const } : {}),
        })
        return { ok: true, view: await view(botOf(updated.bot), updated) }
      } catch (error) {
        return { ok: false, error: errorText(error) }
      }
    },
  }
}
