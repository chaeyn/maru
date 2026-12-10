import type { Bot, Conversation } from '@chaeyn/maru-protocol'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppIcon } from '../shared/app-icon'
import { createDockIcon, DOCK_FACE_WAIT_MS, newestUnreadBot, type DockImage } from './dock-icon'
import type { ServerRoster } from './server/client'

const PNG = 'data:image/png;base64,iVBORw0KGgo='

function bot(id: string): Bot {
  return { id } as Bot
}

function chat(
  id: string,
  owner: string,
  unread: number,
  lastAt: string,
  kind: Conversation['kind'] = 'main',
): Conversation {
  return {
    id,
    bot: owner,
    kind,
    title: null,
    model: null,
    effort: null,
    permission: null,
    lastSeq: unread,
    readSeq: 0,
    unread,
    lastAt,
  }
}

function roster(...conversations: Conversation[]): ServerRoster {
  return { bots: [bot('scout'), bot('study'), bot('writer')], conversations }
}

describe('newestUnreadBot', () => {
  it('picks the bot of the newest conversation with unread messages', () => {
    const shown = roster(
      chat('scout-main', 'scout', 2, '2026-12-10T10:00:00Z'),
      chat('study-main', 'study', 1, '2026-12-10T11:00:00Z'),
      chat('writer-main', 'writer', 0, '2026-12-10T12:00:00Z'),
    )
    expect(newestUnreadBot(shown, new Map())).toBe('study')
  })

  it('shows the bot that sent the newest team message, not the coordinator', () => {
    const shown = roster(chat('team-1', 'scout', 1, '2026-12-10T10:00:00Z', 'team'))
    expect(newestUnreadBot(shown, new Map())).toBe('scout')
    expect(newestUnreadBot(shown, new Map([['team-1', 'writer']]))).toBe('writer')
  })

  it('skips senders and owners that are no longer bots', () => {
    const shown = roster(
      chat('gone-main', 'gone', 3, '2026-12-10T12:00:00Z'),
      chat('team-1', 'scout', 1, '2026-12-10T10:00:00Z', 'team'),
    )
    expect(newestUnreadBot(shown, new Map([['team-1', 'gone']]))).toBe('scout')
  })

  it('is empty when everything is read', () => {
    expect(
      newestUnreadBot(roster(chat('scout-main', 'scout', 0, '2026-12-10T10:00:00Z')), new Map()),
    ).toBeNull()
  })
})

describe('createDockIcon', () => {
  let applied: DockImage[]
  let asked: (string | null)[]

  beforeEach(() => {
    vi.useFakeTimers()
    applied = []
    asked = []
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  function dock(chosen: AppIcon = 'color') {
    const icon = createDockIcon({
      apply: (image) => applied.push(image),
      ask: (face) => asked.push(face),
    })
    icon.choose(chosen)
    return icon
  }

  it('asks once for the newest sender after a burst of changes', () => {
    const icon = dock()
    icon.roster(roster(chat('team-1', 'scout', 1, '2026-12-10T10:00:00Z', 'team')))
    icon.noticed('team-1', 'writer')
    expect(asked).toEqual([])
    vi.advanceTimersByTime(DOCK_FACE_WAIT_MS)
    expect(asked).toEqual(['writer'])
    expect(icon.face()).toBe('writer')
  })

  it('shows the drawn face only for the current sender and icon', () => {
    const icon = dock('outline')
    icon.roster(roster(chat('scout-main', 'scout', 1, '2026-12-10T10:00:00Z')))
    vi.advanceTimersByTime(DOCK_FACE_WAIT_MS)
    icon.drawn('study', 'outline', PNG)
    icon.drawn('scout', 'color', PNG)
    expect(applied).toEqual([{ kind: 'chosen', icon: 'outline' }])
    icon.drawn('scout', 'outline', PNG)
    expect(applied.at(-1)).toEqual({ kind: 'face', png: PNG })
  })

  it('restores the chosen icon right away when everything is read', () => {
    const icon = dock()
    icon.roster(roster(chat('scout-main', 'scout', 1, '2026-12-10T10:00:00Z')))
    vi.advanceTimersByTime(DOCK_FACE_WAIT_MS)
    icon.drawn('scout', 'color', PNG)
    icon.roster(roster(chat('scout-main', 'scout', 0, '2026-12-10T10:00:00Z')))
    expect(applied.at(-1)).toEqual({ kind: 'chosen', icon: 'color' })
    expect(asked.at(-1)).toBeNull()
    icon.drawn('scout', 'color', PNG)
    expect(applied.at(-1)).toEqual({ kind: 'chosen', icon: 'color' })
  })

  it('drops a pending ask when the unread clears before it fires', () => {
    const icon = dock()
    icon.roster(roster(chat('scout-main', 'scout', 1, '2026-12-10T10:00:00Z')))
    icon.roster(roster(chat('scout-main', 'scout', 0, '2026-12-10T10:00:00Z')))
    vi.advanceTimersByTime(DOCK_FACE_WAIT_MS)
    expect(asked).toEqual([null])
  })

  it('leaves the face for the renderer to redraw when the chosen icon changes', () => {
    const icon = dock()
    icon.roster(roster(chat('scout-main', 'scout', 1, '2026-12-10T10:00:00Z')))
    vi.advanceTimersByTime(DOCK_FACE_WAIT_MS)
    icon.drawn('scout', 'color', PNG)
    icon.choose('dark-outline')
    expect(applied.at(-1)).toEqual({ kind: 'face', png: PNG })
    icon.drawn('scout', 'dark-outline', PNG)
    expect(applied).toHaveLength(3)
  })

  it('does not touch the Dock again for an unchanged sender', () => {
    const icon = dock()
    const shown = roster(chat('scout-main', 'scout', 1, '2026-12-10T10:00:00Z'))
    icon.roster(shown)
    vi.advanceTimersByTime(DOCK_FACE_WAIT_MS)
    icon.roster(roster(chat('scout-main', 'scout', 2, '2026-12-10T10:05:00Z')))
    vi.advanceTimersByTime(DOCK_FACE_WAIT_MS)
    expect(asked).toEqual(['scout'])
  })

  it('puts the chosen icon back on restore', () => {
    const icon = dock('outline')
    icon.roster(roster(chat('scout-main', 'scout', 1, '2026-12-10T10:00:00Z')))
    vi.advanceTimersByTime(DOCK_FACE_WAIT_MS)
    icon.drawn('scout', 'outline', PNG)
    icon.restore()
    expect(applied.at(-1)).toEqual({ kind: 'chosen', icon: 'outline' })
  })
})
