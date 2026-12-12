type StripBox = {
  left: number
  top: number
  right: number
  bottom: number
}

export function scrollDeltaToReveal(
  strip: StripBox,
  item: StripBox,
  pad = 8,
): { x: number; y: number } {
  let x = 0
  let y = 0
  if (item.left < strip.left) x = item.left - strip.left - pad
  else if (item.right > strip.right) x = item.right - strip.right + pad
  if (item.top < strip.top) y = item.top - strip.top - pad
  else if (item.bottom > strip.bottom) y = item.bottom - strip.bottom + pad
  return { x, y }
}

type TabEdge = {
  left: number
  right: number
}

export function horizontalTabDelta(
  tabs: readonly TabEdge[],
  selected: number,
  viewLeft: number,
  viewRight: number,
): number {
  const tab = tabs[selected]
  if (!tab) return 0
  const view = viewRight - viewLeft
  if (view <= 0) return 0
  let origin = tab.left
  for (let index = 0; index <= selected && index < tabs.length; index += 1) {
    const start = tabs[index]?.left ?? tab.left
    if (tab.right - start <= view + 0.5) origin = start
  }
  return origin - viewLeft
}

export function revealSelectedTab(strip: HTMLElement): void {
  const tabs = [...strip.querySelectorAll<HTMLElement>('[role="tab"]')]
  const selected = tabs.findIndex((tab) => tab.getAttribute('aria-selected') === 'true')
  const tab = selected < 0 ? undefined : tabs[selected]
  if (!tab || selected < 0) return
  const stripBox = strip.getBoundingClientRect()
  const first = tabs[0]?.getBoundingClientRect()
  const second = tabs[1]?.getBoundingClientRect()
  const row = tabs.length < 2 || Math.abs((second?.top ?? 0) - (first?.top ?? 0)) < 4
  if (row && strip.scrollWidth > strip.clientWidth + 1) {
    const delta = horizontalTabDelta(
      tabs.map((item) => {
        const box = item.getBoundingClientRect()
        return { left: box.left, right: box.right }
      }),
      selected,
      stripBox.left,
      stripBox.right,
    )
    if (delta !== 0) strip.scrollLeft += delta
    return
  }
  const delta = scrollDeltaToReveal(stripBox, tab.getBoundingClientRect())
  if (delta.x !== 0) strip.scrollLeft += delta.x
  if (delta.y !== 0) strip.scrollTop += delta.y
}
