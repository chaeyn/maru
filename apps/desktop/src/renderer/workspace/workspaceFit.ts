import { isSplit, isTabs, type LayoutNode } from './splitTree'

export const PANE_MIN_WIDTH = 240
export const PANE_MIN_HEIGHT = 120

export type WorkspaceSize = {
  readonly width: number
  readonly height: number
}

type PaneMinimums = {
  readonly width: number
  readonly height: number
}

export function workspaceMinSize(
  tree: LayoutNode,
  minimums: PaneMinimums = { width: PANE_MIN_WIDTH, height: PANE_MIN_HEIGHT },
): WorkspaceSize {
  if (isTabs(tree)) return { width: minimums.width, height: minimums.height }
  if (!isSplit(tree)) return { width: minimums.width, height: minimums.height }
  if (tree.children.length === 0) return { width: 0, height: 0 }

  const children = tree.children.map((child) => workspaceMinSize(child, minimums))
  if (tree.direction === 'row') {
    return {
      width: children.reduce((total, child) => total + child.width, 0),
      height: Math.max(...children.map((child) => child.height)),
    }
  }
  return {
    width: Math.max(...children.map((child) => child.width)),
    height: children.reduce((total, child) => total + child.height, 0),
  }
}

export function workspaceFits(
  tree: LayoutNode,
  size: WorkspaceSize,
  minimums: PaneMinimums = { width: PANE_MIN_WIDTH, height: PANE_MIN_HEIGHT },
): boolean {
  if (!(size.width > 0 && size.height > 0)) return true
  const needed = workspaceMinSize(tree, minimums)
  return size.width >= needed.width && size.height >= needed.height
}
