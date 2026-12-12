import type { MessageKey } from './i18n'

export const AVATAR_IDS = [
  'ball',
  'cloud',
  'square',
  'star',
  'cluster',
  'bean',
  'flower',
  'teardrop',
  'capsule',
  'pick',
  'gem',
  'splat',
] as const

export type AvatarId = (typeof AVATAR_IDS)[number]

export const AVATAR_LABELS: Record<AvatarId, MessageKey> = {
  ball: 'sidebar.avatar.ball',
  cloud: 'sidebar.avatar.cloud',
  square: 'sidebar.avatar.square',
  star: 'sidebar.avatar.star',
  cluster: 'sidebar.avatar.cluster',
  bean: 'sidebar.avatar.bean',
  flower: 'sidebar.avatar.flower',
  teardrop: 'sidebar.avatar.teardrop',
  capsule: 'sidebar.avatar.capsule',
  pick: 'sidebar.avatar.pick',
  gem: 'sidebar.avatar.gem',
  splat: 'sidebar.avatar.splat',
}

const LEGACY_AVATAR_IDS: Readonly<Record<string, AvatarId>> = {
  plain: 'ball',
  spects: 'square',
  sprout: 'cluster',
  beanie: 'cloud',
  bow: 'capsule',
  antenna: 'splat',
  spark: 'star',
  phones: 'cloud',
  lens: 'ball',
  cone: 'pick',
  leaf: 'teardrop',
  blush: 'bean',
  ribbon: 'capsule',
  crown: 'gem',
  moon: 'bean',
}

type AvatarColor = {
  slot: number
  label: MessageKey
  body: string
  eye: string
  lightEyes: boolean
}

const LEGACY_AVATAR_BODIES = [
  '#3B82F6',
  '#8B5CF6',
  '#059669',
  '#CC6A08',
  '#DB2777',
  '#0D9488',
  '#A16207',
  '#64748B',
  '#5A940C',
  '#EF4444',
] as const

function createAvatarColor(
  slot: number,
  label: MessageKey,
  body: string,
  lightEyes = false,
): AvatarColor {
  const channel = (offset: number) =>
    Math.round(Number.parseInt(body.slice(offset, offset + 2), 16) * 0.45)
      .toString(16)
      .padStart(2, '0')
  const eye = lightEyes ? '#F4F3F7' : `#${channel(1)}${channel(3)}${channel(5)}`.toUpperCase()
  return { slot, label, body, eye, lightEyes }
}

const SKY_BLUE = createAvatarColor(1, 'sidebar.avatarColor.skyBlue', '#66CDF9')

export const AVATAR_COLORS: readonly AvatarColor[] = [
  SKY_BLUE,
  createAvatarColor(5, 'sidebar.avatarColor.pink', '#FEB4D3'),
  createAvatarColor(2, 'sidebar.avatarColor.lavender', '#C7A7F5'),
  createAvatarColor(10, 'sidebar.avatarColor.red', '#F54F50'),
  createAvatarColor(4, 'sidebar.avatarColor.yellow', '#FEE176'),
  createAvatarColor(8, 'sidebar.avatarColor.lightGray', '#DADBEA'),
  createAvatarColor(7, 'sidebar.avatarColor.charcoal', '#353438', true),
  createAvatarColor(3, 'sidebar.avatarColor.mint', '#9AF6BE'),
  createAvatarColor(11, 'sidebar.avatarColor.orange', '#EE7C37'),
]

export function avatarColor(slot: number): AvatarColor {
  const displaySlot = slot === 6 || slot === 9 ? 3 : slot
  return AVATAR_COLORS.find((color) => color.slot === displaySlot) ?? SKY_BLUE
}

export function colorSlotOf(color: string | undefined): number | undefined {
  const hex = color?.toUpperCase()
  const current = AVATAR_COLORS.find((entry) => entry.body === hex)
  if (current) return current.slot
  const legacyIndex = LEGACY_AVATAR_BODIES.findIndex((body) => body === hex)
  return legacyIndex < 0 ? undefined : avatarColor(legacyIndex + 1).slot
}

export const DISPLAY_NAME_MAX = 48

export type BotAppearanceOverride = {
  avatarId?: AvatarId
  colorSlot?: number
  displayName?: string
}

export type BotAppearanceMap = Record<string, BotAppearanceOverride>

export type ResolvedBotAppearance = {
  avatarId: AvatarId
  colorSlot: number
  displayName: string
}

export const BOT_APPEARANCE_CHANNELS = {
  get: 'bot-appearance:get',
  set: 'bot-appearance:set',
  changed: 'bot-appearance:changed',
} as const

export type BotAppearanceApi = {
  get(): Promise<BotAppearanceMap>
  set(agentId: string, override: BotAppearanceOverride | null): Promise<BotAppearanceMap>
  onChange(listener: (map: BotAppearanceMap) => void): () => void
}

const AVATAR_SET = new Set<string>(AVATAR_IDS)

function appearanceSlot(id: string, count: number): number {
  let hash = 0
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return (hash % count) + 1
}

function isAvatarId(value: unknown): value is AvatarId {
  return typeof value === 'string' && AVATAR_SET.has(value)
}

export function parseAvatarId(value: unknown): AvatarId | undefined {
  if (isAvatarId(value)) return value
  return typeof value === 'string' ? LEGACY_AVATAR_IDS[value] : undefined
}

export function isColorSlot(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 1 &&
    (value <= LEGACY_AVATAR_BODIES.length || AVATAR_COLORS.some(({ slot }) => slot === value))
  )
}

export function defaultAvatarId(agentId: string): AvatarId {
  return AVATAR_IDS[appearanceSlot(agentId, AVATAR_IDS.length) - 1] ?? 'ball'
}

export function defaultColorSlot(agentId: string): number {
  return avatarColor(appearanceSlot(`color:${agentId}`, LEGACY_AVATAR_BODIES.length)).slot
}

export function resolveBotAppearance(
  agentId: string,
  agentName: string,
  override: BotAppearanceOverride | undefined,
): ResolvedBotAppearance {
  const displayName = override?.displayName?.trim()
  return {
    avatarId: parseAvatarId(override?.avatarId) ?? defaultAvatarId(agentId),
    colorSlot:
      override?.colorSlot !== undefined && isColorSlot(override.colorSlot)
        ? avatarColor(override.colorSlot).slot
        : defaultColorSlot(agentId),
    displayName: displayName && displayName.length > 0 ? displayName : agentName,
  }
}

export function mentionColor(
  agentId: string,
  agentName: string,
  override: BotAppearanceOverride | undefined,
): string {
  return avatarColor(resolveBotAppearance(agentId, agentName, override).colorSlot).body
}

export function parseBotAppearanceOverride(raw: unknown): BotAppearanceOverride | string {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return 'not an object'
  const { avatarId, colorSlot, displayName } = raw as Record<string, unknown>
  const next: BotAppearanceOverride = {}
  if (avatarId !== undefined) {
    const parsed = parseAvatarId(avatarId)
    if (!parsed) return 'unknown avatar'
    next.avatarId = parsed
  }
  if (colorSlot !== undefined) {
    if (!isColorSlot(colorSlot)) return 'color out of range'
    next.colorSlot = colorSlot
  }
  if (displayName !== undefined) {
    if (typeof displayName !== 'string') return 'display name must be a string'
    const trimmed = displayName.trim()
    if (trimmed.length > DISPLAY_NAME_MAX) return 'display name too long'
    if (trimmed.length > 0) next.displayName = trimmed
  }
  return next
}

export function parseBotAppearanceMap(raw: unknown): BotAppearanceMap | string {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return 'not an object'
  const agents = (raw as { agents?: unknown }).agents
  if (agents === undefined) return {}
  if (typeof agents !== 'object' || agents === null || Array.isArray(agents))
    return 'agents must be an object'
  const map: BotAppearanceMap = {}
  for (const [agentId, value] of Object.entries(agents)) {
    if (typeof agentId !== 'string' || agentId.trim() === '') return 'empty agent id'
    if (agentId.length > 128) return 'agent id too long'
    const parsed = parseBotAppearanceOverride(value)
    if (typeof parsed === 'string') return parsed
    if (Object.keys(parsed).length > 0) map[agentId] = parsed
  }
  return map
}
