import { t } from './i18n'

export type MemoryType =
  | 'profile'
  | 'facts'
  | 'episodic'
  | 'site'
  | 'work'
  | 'artifacts-code'
  | 'artifacts-logs'
  | 'artifacts-cache'
  | 'history'
  | 'shared'

export const MEMORY_TURN_BUDGET_CHARS = 20_000
const MEMORY_PROFILE_SOFT_CAP_CHARS = 4_000
export const MEMORY_FACTS_SOFT_CAP_CHARS = 12_000
export const MEMORY_RECALL_ROOM_CHARS = 600
const MEMORY_BUDGET_WARN_RATIO = 0.8

export const MEMORY_CANONICAL = {
  profile: 'USER.md',
  facts: 'MEMORY.md',
  history: 'memory/history.log',
} as const

export const MEMORY_TARGET = {
  profile: 'memory/profile.md',
  facts: 'memory/facts.md',
  superseded: 'memory/superseded.md',
  history: 'memory/history.log',
  sitesDir: 'memory/sites',
  episodicDir: 'memory/episodic',
  workDir: 'work',
  artifactsCode: 'artifacts/code',
  artifactsLogs: 'artifacts/logs',
  artifactsCache: 'artifacts/cache',
  sharedDir: 'shared',
} as const

const EPISODIC_FLAT = /^memory\/(\d{4}-\d{2}-\d{2})(?:-[^.]+)?\.md$/
const EPISODIC_NESTED = /^memory\/episodic\/(\d{4}-\d{2}-\d{2})(?:-[^.]+)?\.md$/
const SITE_PATH = /^memory\/sites\/([^/]+)\.md$/
const WORK_PATH = /^work\/([^/]+)\/(brief|decisions|result-\d{8})\.md$/
const ARTIFACT_CODE = /^artifacts\/code\/(.+)$/
const ARTIFACT_LOGS = /^artifacts\/logs\/(.+)$/
const ARTIFACT_CACHE = /^artifacts\/cache\/(.+)$/
const SHARED_PATH = /^shared\/(.+)$/

type MemoryPathKind =
  | { readonly type: 'profile'; readonly canonical: true }
  | { readonly type: 'profile'; readonly canonical: false }
  | { readonly type: 'facts'; readonly canonical: true }
  | { readonly type: 'facts'; readonly canonical: false }
  | { readonly type: 'episodic'; readonly date: string; readonly nested: boolean }
  | { readonly type: 'site'; readonly id: string }
  | { readonly type: 'work'; readonly task: string; readonly file: string }
  | { readonly type: 'artifacts-code'; readonly relative: string }
  | { readonly type: 'artifacts-logs'; readonly relative: string }
  | { readonly type: 'artifacts-cache'; readonly relative: string }
  | { readonly type: 'history' }
  | { readonly type: 'shared'; readonly relative: string }

export function classifyMemoryPath(name: string): MemoryPathKind | null {
  if (name === MEMORY_CANONICAL.profile) return { type: 'profile', canonical: true }
  if (name === MEMORY_TARGET.profile) return { type: 'profile', canonical: false }
  if (name === MEMORY_CANONICAL.facts) return { type: 'facts', canonical: true }
  if (name === MEMORY_TARGET.facts) return { type: 'facts', canonical: false }
  if (name === MEMORY_CANONICAL.history) return { type: 'history' }

  const episodicNested = EPISODIC_NESTED.exec(name)
  const nestedDate = episodicNested?.[1]
  if (nestedDate) {
    return { type: 'episodic', date: nestedDate, nested: true }
  }
  const episodicFlat = EPISODIC_FLAT.exec(name)
  const flatDate = episodicFlat?.[1]
  if (flatDate) {
    return { type: 'episodic', date: flatDate, nested: false }
  }

  const site = SITE_PATH.exec(name)
  const siteId = site?.[1]
  if (siteId) return { type: 'site', id: siteId }

  const work = WORK_PATH.exec(name)
  const workTask = work?.[1]
  const workFile = work?.[2]
  if (workTask && workFile) return { type: 'work', task: workTask, file: workFile }

  const code = ARTIFACT_CODE.exec(name)
  const codeRelative = code?.[1]
  if (codeRelative) return { type: 'artifacts-code', relative: codeRelative }
  const logs = ARTIFACT_LOGS.exec(name)
  const logsRelative = logs?.[1]
  if (logsRelative) return { type: 'artifacts-logs', relative: logsRelative }
  const cache = ARTIFACT_CACHE.exec(name)
  const cacheRelative = cache?.[1]
  if (cacheRelative) return { type: 'artifacts-cache', relative: cacheRelative }

  const shared = SHARED_PATH.exec(name)
  const sharedRelative = shared?.[1]
  if (sharedRelative) return { type: 'shared', relative: sharedRelative }

  return null
}

export function memoryTypeOfPath(name: string): MemoryType | null {
  return classifyMemoryPath(name)?.type ?? null
}

type TurnLoadingPart = {
  readonly name: string
  readonly content: string
}

export type TurnLoadingAssessment = {
  readonly totalChars: number
  readonly budgetChars: number
  readonly ratio: number
  readonly warn: boolean
  readonly exceedsBudget: boolean
  readonly warnings: readonly string[]
  readonly parts: readonly {
    readonly name: string
    readonly chars: number
    readonly softCap: number | null
    readonly overSoftCap: boolean
  }[]
}

export function assessTurnLoading(parts: {
  readonly profile: TurnLoadingPart
  readonly facts: TurnLoadingPart
  readonly brief?: TurnLoadingPart | null
  readonly decisions?: TurnLoadingPart | null
}): TurnLoadingAssessment {
  const rows: {
    name: string
    content: string
    softCap: number | null
  }[] = [
    {
      name: parts.profile.name,
      content: parts.profile.content,
      softCap: MEMORY_PROFILE_SOFT_CAP_CHARS,
    },
    { name: parts.facts.name, content: parts.facts.content, softCap: MEMORY_FACTS_SOFT_CAP_CHARS },
  ]
  if (parts.brief)
    rows.push({ name: parts.brief.name, content: parts.brief.content, softCap: null })
  if (parts.decisions) {
    rows.push({ name: parts.decisions.name, content: parts.decisions.content, softCap: null })
  }

  const scored = rows.map((row) => {
    const chars = row.content.length
    const overSoftCap = row.softCap !== null && chars > row.softCap
    return { name: row.name, chars, softCap: row.softCap, overSoftCap }
  })
  const totalChars = scored.reduce((sum, row) => sum + row.chars, 0)
  const ratio = totalChars / MEMORY_TURN_BUDGET_CHARS
  const exceedsBudget = totalChars > MEMORY_TURN_BUDGET_CHARS
  const warn = ratio >= MEMORY_BUDGET_WARN_RATIO
  const warnings: string[] = []
  if (warn && !exceedsBudget) {
    warnings.push(
      t('memory.budget.near', {
        percent: Math.round(ratio * 100),
        budget: MEMORY_TURN_BUDGET_CHARS,
      }),
    )
  }
  if (exceedsBudget) {
    warnings.push(t('memory.budget.over', { total: totalChars, budget: MEMORY_TURN_BUDGET_CHARS }))
  }
  for (const row of scored) {
    if (row.overSoftCap && row.softCap !== null) {
      warnings.push(
        t('memory.budget.softCap', { name: row.name, chars: row.chars, cap: row.softCap }),
      )
    }
  }
  return {
    totalChars,
    budgetChars: MEMORY_TURN_BUDGET_CHARS,
    ratio,
    warn,
    exceedsBudget,
    warnings,
    parts: scored,
  }
}

type MigrationPlanItem = {
  readonly type: 'profile' | 'facts' | 'episodic'
  readonly from: string
  readonly to: string
  readonly action: 'copy-if-missing'
}

export function planMemoryMigration(listedNames: readonly string[]): MigrationPlanItem[] {
  const set = new Set(listedNames)
  const plan: MigrationPlanItem[] = []

  const hasProfile = set.has(MEMORY_CANONICAL.profile)
  const hasProfileTarget = set.has(MEMORY_TARGET.profile)
  if (hasProfile && !hasProfileTarget) {
    plan.push({
      type: 'profile',
      from: MEMORY_CANONICAL.profile,
      to: MEMORY_TARGET.profile,
      action: 'copy-if-missing',
    })
  }

  const hasFacts = set.has(MEMORY_CANONICAL.facts)
  const hasFactsTarget = set.has(MEMORY_TARGET.facts)
  if (hasFacts && !hasFactsTarget) {
    plan.push({
      type: 'facts',
      from: MEMORY_CANONICAL.facts,
      to: MEMORY_TARGET.facts,
      action: 'copy-if-missing',
    })
  }

  for (const name of listedNames) {
    const kind = classifyMemoryPath(name)
    if (!kind || kind.type !== 'episodic' || kind.nested) continue
    const target = `${MEMORY_TARGET.episodicDir}/${kind.date}.md`
    if (set.has(target)) continue
    plan.push({ type: 'episodic', from: name, to: target, action: 'copy-if-missing' })
  }

  return plan
}

export type MemoryGap = 'allowlist' | 'no-delete' | 'no-tree-list' | 'history-local-only'

export function typeReachableViaAgentsFiles(type: MemoryType): boolean {
  return type === 'profile' || type === 'facts' || type === 'episodic'
}
