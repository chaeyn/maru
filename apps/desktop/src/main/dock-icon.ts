import type { AppIcon } from '../shared/app-icon'
import { EMPTY_ROSTER, type ServerRoster } from './server/client'

export const DOCK_FACE_WAIT_MS = 1000

export type DockImage = { kind: 'chosen'; icon: AppIcon } | { kind: 'face'; png: string }

export type DockIcon = {
  choose(icon: AppIcon): void
  roster(roster: ServerRoster): void
  noticed(conversation: string, bot: string): void
  drawn(bot: string, icon: AppIcon, png: string): void
  face(): string | null
  restore(): void
}

export function newestUnreadBot(
  roster: ServerRoster,
  senders: ReadonlyMap<string, string>,
): string | null {
  const bots = new Set(roster.bots.map((bot) => bot.id))
  let newest: { bot: string; at: number } | null = null
  for (const conversation of roster.conversations) {
    if (conversation.kind !== 'main' && conversation.kind !== 'team') continue
    if (conversation.unread === 0) continue
    const sender = senders.get(conversation.id)
    const bot = sender && bots.has(sender) ? sender : conversation.bot
    if (!bots.has(bot)) continue
    const at = Date.parse(conversation.lastAt ?? '') || 0
    if (!newest || at > newest.at) newest = { bot, at }
  }
  return newest?.bot ?? null
}

export function createDockIcon(deps: {
  apply(image: DockImage): void
  ask(bot: string | null): void
}): DockIcon {
  const senders = new Map<string, string>()
  let roster = EMPTY_ROSTER
  let chosen: AppIcon | null = null
  let face: string | null = null
  let timer: ReturnType<typeof setTimeout> | null = null

  const showChosen = () => {
    if (chosen) deps.apply({ kind: 'chosen', icon: chosen })
  }

  const update = () => {
    const next = newestUnreadBot(roster, senders)
    if (next === face) return
    face = next
    if (next === null) {
      if (timer) clearTimeout(timer)
      timer = null
      showChosen()
      deps.ask(null)
      return
    }
    timer ??= setTimeout(() => {
      timer = null
      deps.ask(face)
    }, DOCK_FACE_WAIT_MS)
  }

  return {
    choose(icon) {
      if (icon === chosen) return
      chosen = icon
      if (face === null) showChosen()
    },
    roster(next) {
      roster = next
      update()
    },
    noticed(conversation, bot) {
      senders.set(conversation, bot)
      update()
    },
    drawn(bot, icon, png) {
      if (bot !== face || icon !== chosen || timer) return
      deps.apply({ kind: 'face', png })
    },
    face: () => face,
    restore() {
      if (timer) clearTimeout(timer)
      timer = null
      showChosen()
    },
  }
}
