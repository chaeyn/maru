import {
  ARTIFACT_MARKDOWN_PATH,
  ARTIFACT_PAGE_PATH,
  ARTIFACT_SVG_PATH,
  artifactKindOf,
  artifactUrl,
} from '../../shared/artifacts'
import { nfc } from '../../shared/nfc'
import type { ListedArtifact } from '../../shared/artifactList'
import { openArtifactVersion } from '../workspace/workspaceStore'

function artifactPath(entry: { name: string; type: string }): string {
  const kind = artifactKindOf({ name: entry.name, mimeType: entry.type })
  if (kind === 'markdown') return ARTIFACT_MARKDOWN_PATH
  if (kind === 'svg') return ARTIFACT_SVG_PATH
  return ARTIFACT_PAGE_PATH
}

function artifactDisplayName(name: string): string {
  const normalized = nfc(name)
  return normalized.replace(/\.(?:html?|md|markdown|svg)$/i, '') || normalized
}

type ArtifactPaletteRow = {
  id: string
  title: string
  detail: string
  entry: ListedArtifact
  rows: readonly ListedArtifact[]
}

export function artifactPaletteRows(
  rows: readonly ListedArtifact[],
  rawQuery: string,
): ArtifactPaletteRow[] {
  const query = nfc(rawQuery.trim()).toLowerCase()
  return rows
    .map((entry, index) => ({
      id: `artifact:${String(index)}:${entry.message}:${entry.media}`,
      title: nfc(entry.name),
      detail: `${entry.conversationTitle} · ${entry.time.slice(0, 10)}`,
      entry,
      rows,
    }))
    .filter((row) =>
      [row.title, row.detail, row.entry.conversationTitle].some((field) =>
        field.toLowerCase().includes(query),
      ),
    )
}

export function openListedArtifact(entry: ListedArtifact, rows: readonly ListedArtifact[]): void {
  const path = artifactPath(entry)
  const siblingUrls = rows
    .filter(
      (other) =>
        other.conversation === entry.conversation &&
        nfc(other.name) === nfc(entry.name) &&
        !(other.message === entry.message && other.media === entry.media),
    )
    .map((other) => artifactUrl(other.media, artifactPath(other)))
  openArtifactVersion(artifactUrl(entry.media, path), siblingUrls, {
    name: artifactDisplayName(entry.name),
  })
}
