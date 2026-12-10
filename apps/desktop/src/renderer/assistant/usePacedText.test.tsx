// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextShown, REVEAL_CATCH_UP_MS, usePacedText } from './usePacedText'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function Paced({ text }: { text: string }) {
  return <p>{usePacedText(text)}</p>
}

function wait(ms: number) {
  for (let at = 0; at < ms; at += 11) {
    act(() => {
      vi.advanceTimersByTime(11)
    })
  }
}

function reveal(shown: number, text: string, stepMs: number, totalMs: number): number[] {
  const steps: number[] = []
  for (let at = stepMs; at <= totalMs; at += stepMs) {
    shown = nextShown(shown, text, stepMs)
    steps.push(shown)
  }
  return steps
}

describe('paced reveal', () => {
  it('shows whole words at no less than 90 characters a second', () => {
    const text = 'one two three four five six seven eight nine ten '.repeat(4)
    const shown = reveal(0, text, 50, 50)
    expect(shown[0]).toBeGreaterThanOrEqual(5)
    expect(text[shown[0] ?? 0]).toMatch(/\s/)
  })

  it('speeds up for a long burst so it reaches the end soon after', () => {
    const text = 'word '.repeat(400)
    const steps = reveal(0, text, 33, 2000)
    expect(steps[0]).toBeLessThan(text.length / 2)
    expect(steps.at(-1)).toBe(text.length)
  })

  it('shows text already there at once and reveals what arrives later over time', () => {
    vi.useFakeTimers()
    const view = render(<Paced text="Here is" />)
    expect(view.container.textContent).toBe('Here is')
    view.rerender(<Paced text={`Here is ${'a long reply '.repeat(20)}`} />)
    expect(view.container.textContent).toBe('Here is')
    wait(100)
    const partly = view.container.textContent ?? ''
    expect(partly.length).toBeGreaterThan('Here is'.length)
    expect(partly.length).toBeLessThan(200)
    wait(REVEAL_CATCH_UP_MS * 5)
    expect(view.container.textContent).toBe(`Here is ${'a long reply '.repeat(20)}`)
  })

  it('shows text as it arrives under reduced motion', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce') }))
    const view = render(<Paced text="Here" />)
    view.rerender(<Paced text="Here is the whole reply" />)
    expect(view.container.textContent).toBe('Here is the whole reply')
  })
})
