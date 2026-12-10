import { afterEach, describe, expect, it } from 'vitest'
import type { StepStatus } from '../../shared/assistant'
import { setCurrentLanguage } from '../../shared/i18n'
import { isIconName } from './icons'
import { presentStep, presentStepSummary } from './stepLabel'

const step = (
  tool: string,
  title: string,
  input: string | null = null,
  status: StepStatus = 'running',
) => presentStep({ tool, title, input, status })

describe('presentStep', () => {
  it('words a raw connector id used as the title', () => {
    expect(step('gmail/work', 'gmail/work send_message').label).toBe('Gmail (work): send message')
  })

  it('labels a search from its query and ignores raw output', () => {
    expect(step('web_search', 'https://example.com/issues/1', '{"query":"venue notes"}')).toEqual({
      icon: 'search',
      label: 'Searching "venue notes"',
    })
    expect(step('search', '1 PNG image data, 640 x 480', '{"q":"offsite venue"}').label).toBe(
      'Searching "offsite venue"',
    )
  })

  it('keeps a human title when the input is not arguments', () => {
    expect(step('exec', 'Exec ls notes', 'ls notes')).toEqual({
      icon: 'fileCode',
      label: 'Exec ls notes',
    })
    expect(step('web_search', 'Web search benchmarks', null).label).toBe('Web search benchmarks')
    expect(step('bash', 'Bash npm test').label).toBe('Bash npm test')
  })

  it('reads a command, and prefers the description the model gave', () => {
    expect(step('shell', 'artifact-utf8 0', '{"command":"rg -n venue notes"}').label).toBe(
      'rg -n venue notes',
    )
    expect(
      step(
        'shell',
        'artifact-utf8 0',
        '{"command":"rg -n venue notes","description":"Checking open tabs"}',
      ).label,
    ).toBe('Checking open tabs')
    expect(step('process', 'Process poll p1', '{"action":"poll","sessionId":"p1"}').label).toBe(
      'Check command status',
    )
    expect(step('exec', 'Exit code 1', null).label).toBe('Command')
  })

  it('keeps the same command label during and after execution', () => {
    const input = '{"command":"printf ok"}'
    expect(step('shell', 'Shell', input, 'running').label).toBe('printf ok')
    expect(step('shell', 'Shell', input, 'done').label).toBe('printf ok')
    expect(step('shell', 'Shell', input, 'error').label).toBe('printf ok')
    expect(step('exec', 'Exit code 1', null, 'error').label).toBe('Command')
    expect(step('bash', 'Bash npm test', null, 'done').label).toBe('Bash npm test')
  })

  it('names files, history, memory, connectors, and workers from arguments', () => {
    expect(step('read', '1 PNG image data, 640 x 480', '{"path":"notes/offsite.md"}')).toEqual({
      icon: 'file',
      label: 'Reading offsite.md',
    })
    expect(step('read', 'skill', '{"path":"skill:brief"}').label).toBe('Reading brief')
    expect(step('write', '/tmp/note.md', '{"path":"notes/plan.md"}').label).toBe('Writing plan.md')
    expect(step('edit', 'edited', '{"file_path":"notes/plan.md"}').label).toBe('Editing plan.md')
    expect(step('history', '/notes/log', '{"query":"VPS"}')).toEqual({
      icon: 'clock',
      label: 'Searching history for "VPS"',
    })
    expect(step('memory_search', 'memory', '{"query":"offsite"}')).toEqual({
      icon: 'chip',
      label: 'Searching memory for "offsite"',
    })
    expect(
      step('connector_call', 'ok', '{"connection":"calendar/work","tool":"list_events"}'),
    ).toEqual({ icon: 'bolt', label: 'Calendar (work): list events' })
    expect(step('worker', 'Started Worker', '{"title":"Price check"}')).toEqual({
      icon: 'subagents',
      label: 'Started Worker Price check',
    })
  })

  it('treats a JSON summary as arguments when the arguments field is empty', () => {
    expect(step('search', '{"query":"venue notes"}', '{}').label).toBe('Searching "venue notes"')
    expect(step('mcp__calendar__list_events', 'raw', null)).toEqual({
      icon: 'bolt',
      label: 'Calendar: list events',
    })
    expect(step('web_fetch', 'page', '{"url":"https://example.com/notes"}').label).toBe(
      'Reading example.com/notes',
    )
    expect(step('browser', 'tabs', '{"action":"list_tabs"}').label).toBe('Checking open tabs')
  })

  it('clips a long query inside the quotes and never uses a long blob as the title', () => {
    const query = 'a'.repeat(80)
    expect(step('search', 'notes', JSON.stringify({ query })).label).toBe(
      `Searching "${'a'.repeat(47)}…"`,
    )
    expect(step('read', 'x'.repeat(200), null).label).toBe('Reading a file')
    expect(
      step('sessions_history', 'Session History session agent:research:main, limit 15'),
    ).toEqual({
      icon: 'fileCode',
      label: 'Session History session agent:research:main, limit 15',
    })
  })
})

describe('presentStepSummary', () => {
  afterEach(() => setCurrentLanguage('en'))

  it('uses a localized action in place of an opaque command or connector identifier', () => {
    const shell = {
      tool: 'shell',
      title: 'Shell',
      input: '{"command":"printf ok","description":"Checking the console"}',
      status: 'running',
    } as const

    expect(presentStepSummary(shell).label).toBe('Running a command')
    setCurrentLanguage('ko')
    expect(presentStepSummary(shell).label).toBe('명령 실행 중')
    expect(presentStep(shell).label).toBe('Checking the console')
    expect(
      presentStepSummary({
        ...shell,
        tool: 'connector_search',
        input: '{"query":"calendar event lookup"}',
      }).label,
    ).toBe('Connector 검색 중')
    expect(
      presentStepSummary({
        ...shell,
        tool: 'connector_call',
        input: '{"tool":"search_events","connection":"calendar"}',
      }).label,
    ).toBe('연결된 콘텐츠 검색 중')
    expect(presentStepSummary({ ...shell, tool: 'mcp__calendar__list_events' }).label).toBe(
      '연결된 콘텐츠 확인 중',
    )
  })

  it('names a structured search location and keeps the query in the detailed row', () => {
    const search = {
      tool: 'search',
      title: 'Search',
      input: '{"query":"review","path":"notes/guide.md"}',
      status: 'running',
    } as const

    setCurrentLanguage('ko')
    expect(presentStepSummary(search)).toEqual({ icon: 'search', label: 'guide.md에서 검색 중' })
    expect(presentStepSummary({ ...search, status: 'done' }).label).toBe('guide.md에서 검색')
    expect(presentStep(search).label).toBe('"review" 검색 중')
  })

  it('keeps settled summaries neutral when a step has finished or failed', () => {
    setCurrentLanguage('ko')
    const shell = { tool: 'shell', title: 'Shell', input: '{"command":"printf ok"}' }
    expect(presentStepSummary({ ...shell, status: 'done' }).label).toBe('명령 실행')
    expect(presentStepSummary({ ...shell, status: 'error' }).label).toBe('명령 실행')
    expect(presentStep({ ...shell, status: 'error' }).label).toBe('printf ok')
  })
})

describe('step icons', () => {
  it('names only icons the icon set draws', () => {
    for (const tool of [
      'shell',
      'exec',
      'grep',
      'connector_search',
      'connector_call',
      'history',
      'memory_search',
      'read',
      'write',
      'edit',
      'web_fetch',
      'browser',
      'worker',
      'mcp__maru__shell',
      'unknown_tool',
    ]) {
      expect(isIconName(step(tool, '').icon), tool).toBe(true)
    }
  })

  it('does not accept a name the icon set lacks', () => {
    expect(isIconName('notAnIcon')).toBe(false)
    expect(isIconName('toString')).toBe(false)
  })
})
