// @vitest-environment jsdom
import type { CatchUp } from '@chaeyn/maru-protocol'
import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CatchUpApi } from '../../shared/catch-up'
import { setCatchUpApi, useCatchUp } from './catchUpClient'

const view = (after: number): CatchUp => ({
  after,
  through: after + 3,
  count: 3,
  source: 'structure',
  done: [],
  decide: [],
})

afterEach(() => setCatchUpApi(null))

describe('useCatchUp', () => {
  it('drops the card of an earlier read position when the chat opens at a new one', async () => {
    let away = 95
    const get = vi.fn(async (_key: string, after: number) => ({
      ok: true as const,
      value: after === 10 ? view(10) : null,
    }))
    setCatchUpApi({ get, dismiss: vi.fn() } as unknown as CatchUpApi, () => away)
    const { result, rerender } = renderHook(
      ({ key, after }: { key: string; after: number | null }) => useCatchUp(key, after),
      { initialProps: { key: 'agent:a:main', after: 10 as number | null } },
    )
    await act(async () => undefined)
    expect(result.current.view?.after).toBe(10)
    rerender({ key: 'agent:a:main', after: null })
    expect(result.current.view?.after).toBe(10)
    away = 5
    rerender({ key: 'agent:a:main', after: 14 })
    await act(async () => undefined)
    expect(result.current.view).toBeNull()
    expect(get).toHaveBeenCalledTimes(1)
  })
})
