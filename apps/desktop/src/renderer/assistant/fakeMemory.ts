import {
  assessTurnLoading,
  memoryTypeOfPath,
  planMemoryMigration,
  type MemoryApi,
  type MemoryDeleteInput,
  type MemoryDeleteTypeInput,
  type MemoryFile,
  type MemoryItemSummary,
  type MemorySaveInput,
  type MemorySnapshot,
  type MemoryType,
  type MemoryTypeList,
} from '../../shared/memory'

const HASH = (n: number) => n.toString(16).padStart(64, '0')

type MutableSnapshot = {
  agentId: string
  workspace: string | null
  access: MemorySnapshot['access']
  profile: MemoryFile
  notes: MemoryFile
  journals: MemoryFile[]
  extras: MemoryFile[]
}

function file(name: string, kind: MemoryFile['kind'], content: string, hash: string): MemoryFile {
  return {
    name,
    kind,
    content,
    hash,
    missing: false,
    updatedAtMs: Date.now() - 60_000,
    size: content.length,
    memoryType: memoryTypeOfPath(name),
  }
}

type FakeMemoryVariant = 'few' | 'empty' | 'many' | 'korean'

export function fakeMemoryVariantOf(value: string | null): FakeMemoryVariant {
  return value === 'empty' || value === 'many' || value === 'korean' ? value : 'few'
}

const FEW: MutableSnapshot = {
  agentId: 'chief',
  workspace: '/workspace/chief',
  access: { canWrite: true },
  profile: file(
    'USER.md',
    'profile',
    [
      '# Profile',
      '',
      'Call the user Test Person.',
      'Prefer short answers in plain language.',
      '<!-- observed: 2030-01-01 | status: active -->',
      '',
    ].join('\n'),
    HASH(1),
  ),
  notes: file(
    'MEMORY.md',
    'notes',
    [
      '# Memory',
      '',
      '- Staging server hostname is test-box. (as of 2030-01-01)',
      '- Weekly plan draft is due Wednesday. (as of 2030-01-10)',
      '- Keep status summaries in plain language.',
      '',
    ].join('\n'),
    HASH(2),
  ),
  journals: [
    file(
      'memory/2030-01-10.md',
      'journal',
      '- 09:00 weekly-brief exit 0 12s: Sent the morning summary.\n',
      HASH(3),
    ),
    file(
      'memory/2030-01-03.md',
      'journal',
      '- 18:30 sync exit 0 4s: Refreshed the parts list.\n',
      HASH(4),
    ),
  ],
  extras: [
    file(
      'memory/superseded.md',
      'notes',
      [
        '- Staging server hostname is old-box. (as of 2029-11-04) (superseded 2030-01-01: Staging server hostname is test-box.)',
        '- Weekly plan draft is due Tuesday. (as of 2029-12-15) (superseded 2030-01-10: Weekly plan draft is due Wednesday.)',
        '',
      ].join('\n'),
      HASH(5),
    ),
  ],
}

function manySnapshot(): MutableSnapshot {
  const longLine = `https://example.com/${'very-long-path-segment-'.repeat(12)}end`
  const facts = Array.from({ length: 90 }, (_, at) => {
    const month = at < 30 ? '01' : at < 60 ? '02' : '03'
    const day = String((at % 28) + 1).padStart(2, '0')
    return `- Fact ${at + 1}: the parts list for the north site keeps the spare pump, the filter set, and the gauge that reads the river level every hour. (as of 2030-${month}-${day})`
  })
  return {
    ...structuredClone(FEW),
    profile: file(
      'USER.md',
      'profile',
      [
        '# Profile',
        '',
        'Call the user Test Person.',
        `Reference: ${longLine}`,
        '',
        '| Topic | Preference |',
        '| --- | --- |',
        '| Answers | Short, plain language, no jargon unless asked for it |',
        '| Reports | A table first, then the details below it |',
        '',
        ...Array.from({ length: 30 }, (_, at) => `- Preference ${at + 1}: keep it brief.`),
        '',
      ].join('\n'),
      HASH(1),
    ),
    notes: file('MEMORY.md', 'notes', ['# Memory', '', ...facts, ''].join('\n'), HASH(2)),
    journals: Array.from({ length: 40 }, (_, at) => {
      const day = new Date(Date.UTC(2030, 0, 40 - at)).toISOString().slice(0, 10)
      const suffix = at % 3 === 0 ? `-${'quarterly-planning-review-with-the-whole-team'}` : ''
      return file(
        `memory/${day}${suffix}.md`,
        'journal',
        `- 09:00 weekly-brief exit 0 12s: Sent the morning summary for ${day}.\n`,
        HASH(100 + at),
      )
    }),
    extras: [
      file(
        'memory/superseded.md',
        'notes',
        [
          '- Staging server hostname is old-box. (as of 2029-11-04) (superseded 2030-01-01: Staging server hostname is test-box.)',
          '- North site river gauge reads every six hours. (as of 2029-10-12) (superseded 2030-01-15: The gauge reads the river level every hour.)',
          '',
        ].join('\n'),
        HASH(5),
      ),
      ...Array.from({ length: 12 }, (_, at) =>
        file(
          `work/${at % 2 === 0 ? 'migrate-the-north-site-inventory-to-the-new-parts-catalog' : `task-${at}`}-${at}/${at % 3 === 0 ? 'decisions' : 'brief'}.md`,
          'notes',
          `# Task ${at}\n\nKeep the old catalog until the new one is checked.\n`,
          HASH(200 + at),
        ),
      ),
      file(
        `artifacts/code/${'nested-folder/'.repeat(6)}generate_the_weekly_inventory_report_for_every_site.py`,
        'notes',
        'print("report")\n',
        HASH(300),
      ),
      file('artifacts/logs/2030-01-10-weekly-brief.log', 'notes', 'exit 0\n', HASH(301)),
      file(
        `memory/sites/${'north-river-gauge-station-'.repeat(3)}.md`,
        'notes',
        '# Site\n',
        HASH(302),
      ),
    ],
  }
}

function koreanSnapshot(): MutableSnapshot {
  return {
    ...structuredClone(FEW),
    profile: file(
      'USER.md',
      'profile',
      [
        '# 프로필',
        '',
        '사용자를 테스트 사용자라고 부른다.',
        '답은 짧고 쉬운 말로 한다. 표가 필요하면 표를 먼저 보여 주고 자세한 설명은 아래에 쓴다.',
        '',
      ].join('\n'),
      HASH(1),
    ),
    notes: file(
      'MEMORY.md',
      'notes',
      [
        '# 메모',
        '',
        '- 주간 계획 초안은 수요일까지 낸다. (as of 2030-01-10)',
        '- 스테이징 서버 이름은 test-box 이다. 배포 전에 항상 상태 점검을 먼저 돌리고 결과를 채널에 남긴다. (as of 2030-01-01)',
        '',
      ].join('\n'),
      HASH(2),
    ),
    journals: [
      file(
        'memory/2030-01-10-주간-회의-정리.md',
        'journal',
        '- 09:00 주간 요약 exit 0 12s: 아침 요약을 보냈다.\n',
        HASH(3),
      ),
      file(
        'memory/2030-01-03.md',
        'journal',
        '- 18:30 동기화 exit 0 4s: 부품 목록을 새로 고쳤다.\n',
        HASH(4),
      ),
    ],
    extras: [
      file(
        'memory/superseded.md',
        'notes',
        [
          '- 주간 계획 초안은 화요일까지 낸다. (as of 2029-12-15) (superseded 2030-01-10: 주간 계획 초안은 수요일까지 낸다.)',
          '- 스테이징 서버 이름은 old-box 이다. (as of 2029-11-04) (superseded 2030-01-01: 스테이징 서버 이름은 test-box 이다.)',
          '',
        ].join('\n'),
        HASH(6),
      ),
      file(
        'work/주간-일정-정리와-회의록-요약/brief.md',
        'notes',
        '# 주간 일정 정리\n\n회의록을 요약해서 월요일 아침에 보낸다.\n',
        HASH(5),
      ),
    ],
  }
}

function emptySnapshot(agentId: string): MutableSnapshot {
  return {
    agentId,
    workspace: `/workspace/${agentId}`,
    access: { canWrite: true },
    profile: {
      name: 'USER.md',
      kind: 'profile',
      content: '',
      hash: null,
      missing: true,
      updatedAtMs: null,
      size: null,
      memoryType: 'profile',
    },
    notes: {
      name: 'MEMORY.md',
      kind: 'notes',
      content: '',
      hash: null,
      missing: true,
      updatedAtMs: null,
      size: null,
      memoryType: 'facts',
    },
    journals: [],
    extras: [],
  }
}

function snapshotFor(agentId: string, variant: FakeMemoryVariant): MutableSnapshot {
  if (agentId !== 'chief' || variant === 'empty') return emptySnapshot(agentId)
  if (variant === 'many') return manySnapshot()
  if (variant === 'korean') return koreanSnapshot()
  return structuredClone(FEW)
}

function allFiles(current: MutableSnapshot): MemoryFile[] {
  return [current.profile, current.notes, ...current.journals, ...current.extras]
}

function findFile(current: MutableSnapshot, name: string): MemoryFile | null {
  return allFiles(current).find((entry) => entry.name === name) ?? null
}

function writeFile(current: MutableSnapshot, next: MemoryFile): void {
  if (next.name === 'USER.md' || next.name === 'memory/profile.md') {
    if (next.name === 'USER.md') current.profile = next
    else {
      const index = current.extras.findIndex((entry) => entry.name === next.name)
      if (index >= 0) current.extras[index] = next
      else current.extras.push(next)
    }
    return
  }
  if (next.name === 'MEMORY.md' || next.name === 'memory/facts.md') {
    if (next.name === 'MEMORY.md') current.notes = next
    else {
      const index = current.extras.findIndex((entry) => entry.name === next.name)
      if (index >= 0) current.extras[index] = next
      else current.extras.push(next)
    }
    return
  }
  const journalIndex = current.journals.findIndex((entry) => entry.name === next.name)
  if (journalIndex >= 0) {
    current.journals[journalIndex] = next
    return
  }
  if (memoryTypeOfPath(next.name) === 'episodic') {
    current.journals.push(next)
    return
  }
  const extraIndex = current.extras.findIndex((entry) => entry.name === next.name)
  if (extraIndex >= 0) current.extras[extraIndex] = next
  else current.extras.push(next)
}

function toList(agentId: string, type: MemoryType, files: MemoryFile[]): MemoryTypeList {
  const items: MemoryItemSummary[] = files
    .filter((entry) => memoryTypeOfPath(entry.name) === type)
    .map((entry) => ({
      name: entry.name,
      type,
      size: entry.size ?? entry.content.length,
      updatedAtMs: entry.updatedAtMs,
      missing: entry.missing,
      hash: entry.hash,
    }))
  return {
    agentId,
    type,
    items,
    gap: type === 'history' && items.length === 0 ? 'history-local-only' : null,
    totalBytes: items.reduce((sum, item) => sum + (item.size ?? 0), 0),
  }
}

export function createFakeMemory(variant: FakeMemoryVariant = 'few'): MemoryApi {
  const store = new Map<string, MutableSnapshot>()
  let hashCounter = 1000
  const nextHash = () => HASH(++hashCounter)

  const get = (agentId: string) => {
    const existing = store.get(agentId)
    if (existing) return existing
    const created = snapshotFor(agentId, variant)
    store.set(agentId, created)
    return created
  }

  return {
    async load(agentId) {
      const current = get(agentId)
      const loading = assessTurnLoading({
        profile: { name: current.profile.name, content: current.profile.content },
        facts: { name: current.notes.name, content: current.notes.content },
      })
      return {
        agentId: current.agentId,
        workspace: current.workspace,
        access: current.access,
        profile: structuredClone(current.profile),
        notes: structuredClone(current.notes),
        journals: structuredClone(current.journals),
        loading,
        gaps: ['no-delete', 'allowlist'],
      }
    },
    async save(input: MemorySaveInput) {
      const current = get(input.agentId)
      const target = findFile(current, input.name)
      if (!target) {
        if (input.expectedHash !== null) {
          return {
            ok: false,
            code: 'conflict',
            file: {
              name: input.name,
              kind: 'notes',
              content: '',
              hash: null,
              missing: true,
              updatedAtMs: null,
              size: null,
              memoryType: memoryTypeOfPath(input.name),
            },
          }
        }
        const created: MemoryFile = {
          name: input.name,
          kind: 'notes',
          content: input.content,
          hash: nextHash(),
          missing: false,
          updatedAtMs: Date.now(),
          size: input.content.length,
          memoryType: memoryTypeOfPath(input.name),
        }
        writeFile(current, created)
        store.set(input.agentId, current)
        return { ok: true, file: structuredClone(created) }
      }
      const expected = input.expectedHash
      const serverHash = target.missing ? null : target.hash
      if (expected !== serverHash) {
        return { ok: false, code: 'conflict', file: structuredClone(target) }
      }
      const next: MemoryFile = {
        ...target,
        content: input.content,
        missing: false,
        hash: nextHash(),
        updatedAtMs: Date.now(),
        size: input.content.length,
        memoryType: memoryTypeOfPath(input.name),
      }
      writeFile(current, next)
      store.set(input.agentId, current)
      return { ok: true, file: structuredClone(next) }
    },
    async listByType(agentId, type) {
      return toList(agentId, type, allFiles(get(agentId)))
    },
    async read(agentId, name) {
      const target = findFile(get(agentId), name)
      if (!target) {
        return {
          name,
          kind: 'notes',
          content: '',
          hash: null,
          missing: true,
          updatedAtMs: null,
          size: null,
          memoryType: memoryTypeOfPath(name),
        }
      }
      return structuredClone(target)
    },
    async deleteItem(input: MemoryDeleteInput) {
      const result = await this.save({
        agentId: input.agentId,
        name: input.name,
        content: '',
        expectedHash: input.expectedHash,
      })
      if (!result.ok) return result
      return { ok: true, file: result.file, cleared: true }
    },
    async deleteType(input: MemoryDeleteTypeInput) {
      const listed = await this.listByType(input.agentId, input.type)
      if ('error' in listed) return { ok: false, code: 'error', reason: listed.error }
      if (listed.gap && listed.items.length === 0) {
        return {
          ok: false,
          code: 'unsupported',
          gap: listed.gap,
          reason: `Cannot clear ${input.type} here.`,
        }
      }
      const cleared: string[] = []
      const skipped: { name: string; reason: string }[] = []
      for (const item of listed.items) {
        if (item.missing) continue
        const result = await this.deleteItem({
          agentId: input.agentId,
          name: item.name,
          expectedHash: item.hash,
        })
        if (result.ok) cleared.push(item.name)
        else skipped.push({ name: item.name, reason: result.code })
      }
      return { ok: true, cleared, skipped }
    },
    async migrate(agentId) {
      const current = get(agentId)
      const names = allFiles(current).map((entry) => entry.name)
      const plan = planMemoryMigration(names)
      const copied: { from: string; to: string }[] = []
      const skipped: { from: string; to: string; reason: string }[] = []
      for (const step of plan) {
        const source = findFile(current, step.from)
        if (!source || source.missing || source.content === '') {
          skipped.push({ from: step.from, to: step.to, reason: 'source empty or missing' })
          continue
        }
        const existing = findFile(current, step.to)
        if (existing && !existing.missing && existing.content !== '') {
          skipped.push({ from: step.from, to: step.to, reason: 'target already present' })
          continue
        }
        writeFile(current, {
          name: step.to,
          kind: source.kind,
          content: source.content,
          hash: HASH(Date.now() % 0xfffff),
          missing: false,
          updatedAtMs: Date.now(),
          size: source.content.length,
          memoryType: memoryTypeOfPath(step.to),
        })
        copied.push({ from: step.from, to: step.to })
      }
      store.set(agentId, current)
      return { ok: true, copied, skipped, gaps: [] }
    },
    async assessLoading(agentId, activeTask = null) {
      const current = get(agentId)
      let brief = null
      let decisions = null
      if (activeTask) {
        const briefFile = findFile(current, activeTask.briefName)
        const decisionsFile = findFile(current, activeTask.decisionsName)
        if (briefFile && !briefFile.missing) {
          brief = { name: briefFile.name, content: briefFile.content }
        }
        if (decisionsFile && !decisionsFile.missing) {
          decisions = { name: decisionsFile.name, content: decisionsFile.content }
        }
      }
      return assessTurnLoading({
        profile: { name: current.profile.name, content: current.profile.content },
        facts: { name: current.notes.name, content: current.notes.content },
        brief,
        decisions,
      })
    },
  }
}
