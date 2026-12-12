import { artifactMediaId, isArtifactUrl } from './artifacts'
import { filePreviewTargetFromRef } from './file-preview'

export function fileArtifactRef(url: string): string {
  return `file:${url}`
}

export function documentArtifactRef(id: string): string {
  return `doc:${id}`
}

export const NOTES_REF = 'notes'

export function notesRef(path: string | null): string {
  return path ? `notes:${path}` : NOTES_REF
}

export function notePathFromRef(ref: string | null): string | null {
  if (ref === null || !ref.startsWith('notes:')) return null
  const path = ref.slice('notes:'.length)
  return path.length > 0 ? path : null
}

export function fileUrlFromRef(ref: string | null): string | null {
  if (ref === null || !ref.startsWith('file:')) return null
  const url = ref.slice('file:'.length)
  return isArtifactUrl(url) ? url : null
}

export function documentIdFromRef(ref: string | null): string | null {
  if (ref === null || !ref.startsWith('doc:')) return null
  const id = ref.slice('doc:'.length)
  return id.length > 0 ? id : null
}

export function openedFileUrl(pane: { kind: string; ref: string | null }): string | null {
  const filed = fileUrlFromRef(pane.ref)
  if (filed) return filed
  if (pane.kind === 'browser' && pane.ref !== null && isArtifactUrl(pane.ref)) return pane.ref
  return null
}

export function artifactMediaIdOfPane(pane: { kind: string; ref: string | null }): string | null {
  const url = openedFileUrl(pane)
  return url === null ? null : artifactMediaId(url)
}

export function paneKeepsGuest(
  pane: { kind: string; ref: string | null } | null | undefined,
): boolean {
  if (!pane) return false
  return pane.kind === 'browser' || fileUrlFromRef(pane.ref) !== null
}

type ArtifactPaneBranch = 'file' | 'attachment' | 'document' | 'list' | 'notes' | 'missing'

export function artifactPaneBranch(pane: { kind: string; ref: string | null }): ArtifactPaneBranch {
  if (pane.kind !== 'artifact') return 'missing'
  if (pane.ref === 'list') return 'list'
  if (pane.ref === NOTES_REF || notePathFromRef(pane.ref)) return 'notes'
  if (fileUrlFromRef(pane.ref)) return 'file'
  if (filePreviewTargetFromRef(pane.ref)) return 'attachment'
  if (documentIdFromRef(pane.ref)) return 'document'
  return 'missing'
}
