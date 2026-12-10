import { describe, expect, it } from 'vitest'
import { firstModelId, parseFirstRunDetection } from './first-run'

describe('first run detection', () => {
  it('reads the first model id of an OpenAI-compatible list', () => {
    expect(firstModelId({ data: [{ id: ' llama3 ' }, { id: 'other' }] })).toBe('llama3')
    expect(firstModelId({ data: [{ id: '' }, { name: 'x' }, { id: 'b' }] })).toBe('b')
  })

  it('finds no model in an empty or odd list', () => {
    expect(firstModelId({ data: [] })).toBeNull()
    expect(firstModelId({})).toBeNull()
    expect(firstModelId(null)).toBeNull()
  })

  it('keeps only known hosts and sources, with loopback base URLs', () => {
    const parsed = parseFirstRunDetection({
      localModels: [
        { id: 'ollama', model: 'llama3', baseUrl: 'http://evil.example.com/v1' },
        { id: 'unknown', model: 'x' },
        { id: 'lm-studio', model: '' },
      ],
      agents: ['codex', 'nope', 'claude-code'],
    })
    expect(parsed.localModels).toEqual([
      { id: 'ollama', label: 'Ollama', baseUrl: 'http://127.0.0.1:11434/v1', model: 'llama3' },
    ])
    expect(parsed.agents).toEqual(['claude-code', 'codex'])
  })

  it('treats a non-object as nothing found', () => {
    expect(parseFirstRunDetection('x')).toEqual({ localModels: [], agents: [] })
  })
})
