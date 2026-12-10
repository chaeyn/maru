import { describe, expect, it, vi } from 'vitest'
import { logRendererConsole } from './console'

function setup() {
  return { warn: vi.fn(), error: vi.fn() }
}

const at = { sourceId: 'file:///app/out/renderer/assets/index-abc.js', lineNumber: 12 }

describe('logRendererConsole', () => {
  it('writes warnings and errors under the renderer scope with their source', () => {
    const log = setup()
    logRendererConsole(log, { ...at, level: 'warning', message: 'slow frame' })
    logRendererConsole(log, { ...at, level: 'error', message: 'render failed' })
    expect(log.warn).toHaveBeenCalledWith('renderer', 'slow frame (index-abc.js:12)')
    expect(log.error).toHaveBeenCalledWith('renderer', 'render failed (index-abc.js:12)')
  })

  it('skips info and debug messages', () => {
    const log = setup()
    logRendererConsole(log, { ...at, level: 'info', message: 'hello' })
    logRendererConsole(log, { ...at, level: 'debug', message: 'trace' })
    expect(log.warn).not.toHaveBeenCalled()
    expect(log.error).not.toHaveBeenCalled()
  })

  it('leaves out an empty source', () => {
    const log = setup()
    logRendererConsole(log, { sourceId: '', lineNumber: 0, level: 'error', message: 'boom' })
    expect(log.error).toHaveBeenCalledWith('renderer', 'boom')
  })
})
