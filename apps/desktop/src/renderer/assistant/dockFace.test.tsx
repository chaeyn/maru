// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DockFaceBridge } from '../../shared/dock-face'
import { botAppearanceStore } from './botAppearance'
import { DOCK_FACE_DISC, avatarMarkup, dockFaceSvg, startDockFace } from './dockFace'
import { appearanceStore } from './settings'

function parse(svg: string): Document {
  return new DOMParser().parseFromString(svg, 'image/svg+xml')
}

describe('avatarMarkup', () => {
  it('draws the sidebar character as a standalone SVG whose references resolve', () => {
    const doc = parse(avatarMarkup({ avatarId: 'ball', colorSlot: 3 }))
    const svg = doc.documentElement
    expect(svg.getAttribute('xmlns')).toBe('http://www.w3.org/2000/svg')
    expect(svg.getAttribute('viewBox')).toBe('0 0 100 100')
    const ids = new Set([...doc.querySelectorAll('[id]')].map((node) => node.id))
    const refs = [...svg.outerHTML.matchAll(/url\(#([^)]+)\)/g)].map((match) => match[1])
    expect(refs.length).toBeGreaterThan(0)
    for (const ref of refs) expect(ids).toContain(ref)
  })
})

describe('dockFaceSvg', () => {
  const doc = parse(dockFaceSvg(avatarMarkup({ avatarId: 'ball', colorSlot: 1 })))
  const svg = doc.documentElement

  it('fills the 1024 px icon canvas', () => {
    expect(svg.getAttribute('viewBox')).toBe('0 0 1024 1024')
  })

  it('puts an outlined disc in the bottom-right corner, inside the canvas', () => {
    const disc = svg.querySelector('circle')
    expect(Number(disc?.getAttribute('cx'))).toBe(DOCK_FACE_DISC.cx)
    expect(Number(disc?.getAttribute('cy'))).toBe(DOCK_FACE_DISC.cy)
    expect(Number(disc?.getAttribute('r'))).toBe(DOCK_FACE_DISC.r)
    expect(disc?.getAttribute('stroke')).toBeTruthy()
    expect(DOCK_FACE_DISC.cx - DOCK_FACE_DISC.r).toBeGreaterThan(512)
    expect(DOCK_FACE_DISC.cy - DOCK_FACE_DISC.r).toBeGreaterThan(512)
    expect(DOCK_FACE_DISC.cx + DOCK_FACE_DISC.r + DOCK_FACE_DISC.outline).toBeLessThanOrEqual(1024)
  })

  it('places the character inside the disc', () => {
    const avatar = svg.querySelector('svg')
    const x = Number(avatar?.getAttribute('x'))
    const size = Number(avatar?.getAttribute('width'))
    expect(avatar?.getAttribute('height')).toBe(String(size))
    expect(x).toBeGreaterThan(DOCK_FACE_DISC.cx - DOCK_FACE_DISC.r)
    expect(x + size).toBeLessThan(DOCK_FACE_DISC.cx + DOCK_FACE_DISC.r)
    expect(avatar?.querySelector('path')).not.toBeNull()
  })
})

describe('startDockFace', () => {
  const stops: (() => void)[] = []
  afterEach(() => {
    for (const stop of stops.splice(0)) stop()
  })

  function bridge(initial: string | null) {
    let listener: ((bot: string | null) => void) | null = null
    const drawn = vi.fn<DockFaceBridge['drawn']>(async () => undefined)
    const fake: DockFaceBridge = {
      current: async () => initial,
      onFace: (next) => {
        listener = next
        return () => {
          listener = null
        }
      },
      drawn,
    }
    return { fake, drawn, push: (bot: string | null) => listener?.(bot) }
  }

  it('draws the current sender on the chosen icon and sends it to the Dock', async () => {
    appearanceStore.set({ ...appearanceStore.get(), appIcon: 'outline' })
    const { fake, drawn } = bridge('scout')
    const draw = vi.fn(async () => 'data:image/png;base64,AAAA')
    stops.push(startDockFace({ bridge: fake, draw }))
    await vi.waitFor(() =>
      expect(drawn).toHaveBeenCalledWith('scout', 'outline', 'data:image/png;base64,AAAA'),
    )
    expect(draw).toHaveBeenCalledWith(
      'outline',
      expect.objectContaining({ avatarId: expect.any(String) }),
    )
  })

  it('redraws when the sender, the app icon or the bot look changes, and not when cleared', async () => {
    appearanceStore.set({ ...appearanceStore.get(), appIcon: 'color' })
    const { fake, drawn, push } = bridge(null)
    const draw = vi.fn(async () => 'data:image/png;base64,AAAA')
    stops.push(startDockFace({ bridge: fake, draw }))
    await Promise.resolve()
    expect(draw).not.toHaveBeenCalled()

    push('study')
    await vi.waitFor(() =>
      expect(drawn).toHaveBeenLastCalledWith('study', 'color', expect.any(String)),
    )
    appearanceStore.set({ ...appearanceStore.get(), appIcon: 'dark-outline' })
    await vi.waitFor(() =>
      expect(drawn).toHaveBeenLastCalledWith('study', 'dark-outline', expect.any(String)),
    )
    await botAppearanceStore.set('study', { avatarId: 'ball', colorSlot: 2 })
    await vi.waitFor(() =>
      expect(draw).toHaveBeenLastCalledWith(
        'dark-outline',
        expect.objectContaining({ avatarId: 'ball', colorSlot: 2 }),
      ),
    )
    const draws = draw.mock.calls.length
    push(null)
    await Promise.resolve()
    expect(draw).toHaveBeenCalledTimes(draws)
  })
})
