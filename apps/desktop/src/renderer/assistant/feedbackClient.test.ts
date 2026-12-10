// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { FeedbackApi, FeedbackDraft } from '../../shared/feedback'
import { prepareFeedback } from './feedbackClient'
import { listToasts, resetToasts } from './toasts'

afterEach(resetToasts)

const draft: FeedbackDraft = {
  id: 'draft-1',
  versions: { app: '20261207.1.0', build: 'abc1234', platform: 'linux-x64', server: null },
  logs: [],
  screenshot: null,
}

function api(prepare: FeedbackApi['prepare']): FeedbackApi {
  return { prepare, send: vi.fn() }
}

describe('prepareFeedback', () => {
  it('returns the draft the main process prepared', async () => {
    await expect(prepareFeedback(api(async () => draft))).resolves.toEqual(draft)
    expect(listToasts()).toEqual([])
  })

  it('shows an error toast and opens nothing when preparing fails', async () => {
    await expect(
      prepareFeedback(api(() => Promise.reject(new Error('capture failed')))),
    ).resolves.toBeNull()
    expect(listToasts().map((toast) => [toast.message, toast.tone])).toEqual([
      ["Couldn't open feedback. Try again.", 'error'],
    ])
  })

  it('shows an error toast without a desktop bridge', async () => {
    await expect(prepareFeedback(null)).resolves.toBeNull()
    expect(listToasts()).toHaveLength(1)
  })

  it('prepares once while a request is still running', async () => {
    let finish: (value: FeedbackDraft) => void = () => undefined
    const prepare = vi.fn(() => new Promise<FeedbackDraft>((resolve) => (finish = resolve)))
    const first = prepareFeedback(api(prepare))
    await expect(prepareFeedback(api(prepare))).resolves.toBeNull()
    await vi.waitFor(() => expect(prepare).toHaveBeenCalledTimes(1))
    finish(draft)
    await expect(first).resolves.toEqual(draft)
  })
})
