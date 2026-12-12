import { artifactMediaId } from '../../shared/artifacts'
import { artifactMediaIdOfPane, fileArtifactRef } from '../../shared/artifact-ref'

export type OpenPane = {
  readonly id: string
  readonly kind: string
  readonly ref: string | null
}

type FileArtifactOpen =
  | { readonly type: 'focus'; readonly paneId: string }
  | { readonly type: 'replace'; readonly paneId: string; readonly ref: string }
  | { readonly type: 'fill'; readonly paneId: string; readonly ref: string }
  | { readonly type: 'create'; readonly ref: string; readonly beside: string | null }

export function planFileArtifactOpen(input: {
  readonly panes: readonly OpenPane[]
  readonly focusedPaneId: string | null
  readonly url: string
  readonly siblingUrls: readonly string[]
  readonly fromPaneId?: string
}): FileArtifactOpen {
  const ref = fileArtifactRef(input.url)
  const mediaId = artifactMediaId(input.url)
  const shown =
    mediaId === null
      ? null
      : (input.panes.find((pane) => artifactMediaIdOfPane(pane) === mediaId) ?? null)
  if (shown) return { type: 'focus', paneId: shown.id }

  const siblingIds = new Set(
    input.siblingUrls.map((url) => artifactMediaId(url)).filter((id): id is string => id !== null),
  )
  const sibling =
    input.fromPaneId || siblingIds.size === 0
      ? null
      : (input.panes.find((pane) => {
          const id = artifactMediaIdOfPane(pane)
          return id !== null && siblingIds.has(id)
        }) ?? null)
  if (sibling) return { type: 'replace', paneId: sibling.id, ref }

  if (input.fromPaneId && input.panes.some((pane) => pane.id === input.fromPaneId)) {
    return { type: 'create', ref, beside: input.fromPaneId }
  }

  const focused = input.panes.find((pane) => pane.id === input.focusedPaneId) ?? null
  if (focused?.kind === 'new') return { type: 'fill', paneId: focused.id, ref }
  return { type: 'create', ref, beside: null }
}
