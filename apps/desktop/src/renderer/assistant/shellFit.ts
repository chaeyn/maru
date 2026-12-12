const RAIL_CHAT_MIN = 240

export function shellRailOpen(_savedOpen: boolean): boolean {
  return false
}

export type ShellFitInput = {
  windowWidth: number
  sidebarWidth: number
  railWidth: number
  railOpen: boolean
  userCollapsed: boolean
}

export function sidebarFoldsForOpenRail(input: ShellFitInput): boolean {
  if (!input.railOpen || input.userCollapsed) return false
  if (input.windowWidth <= 0) return false
  return input.windowWidth < input.sidebarWidth + input.railWidth + RAIL_CHAT_MIN
}

type SidebarToggle = 'toggle' | 'expand-and-close-rail'

export function sidebarToggleAction(input: ShellFitInput): SidebarToggle {
  const visuallyCollapsed = input.userCollapsed || sidebarFoldsForOpenRail(input)
  const expandedWouldCover =
    input.windowWidth > 0 &&
    input.railOpen &&
    input.windowWidth < input.sidebarWidth + input.railWidth + RAIL_CHAT_MIN
  if (visuallyCollapsed && expandedWouldCover) return 'expand-and-close-rail'
  return 'toggle'
}
