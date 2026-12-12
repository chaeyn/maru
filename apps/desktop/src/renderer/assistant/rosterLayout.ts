import { SIDEBAR_WIDTH } from './panelWidths'

const ROSTER_WIDE_MIN = 260

export const ROSTER_MEDIUM_MIN = SIDEBAR_WIDTH.min

export type RosterLayout = 'wide' | 'medium' | 'rail'

export function rosterLayout(width: number, collapsed: boolean): RosterLayout {
  if (collapsed) return 'rail'
  if (width >= ROSTER_WIDE_MIN) return 'wide'
  return 'medium'
}

export function previewMaxChars(layout: RosterLayout): number {
  if (layout === 'medium') return 36
  if (layout === 'wide') return 72
  return 0
}

export function truncatePreview(text: string, layout: RosterLayout): string {
  const max = previewMaxChars(layout)
  if (max <= 0 || text.length <= max) return text
  return `${text.slice(0, Math.max(0, max - 1)).trimEnd()}…`
}
