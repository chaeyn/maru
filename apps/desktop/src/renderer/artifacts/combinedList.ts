import type { ListedArtifact } from '../../shared/artifactList'
import { nfc } from '../../shared/nfc'
import { t } from '../i18n'

export type ChoiceDocument = {
  readonly id: string
  readonly title: string
  readonly kind: 'page' | 'collection'
  readonly updated: string
  readonly trashedAt: string | null
  readonly conversation?: string | null
  readonly name?: string | null
}

export type ArtifactChoice =
  | {
      readonly kind: 'file'
      readonly id: string
      readonly title: string
      readonly detail: string
      readonly time: string
      readonly entry: ListedArtifact
    }
  | {
      readonly kind: 'document'
      readonly id: string
      readonly title: string
      readonly detail: string
      readonly time: string
      readonly documentId: string
    }

type ArtifactChoiceScope = 'account' | { readonly conversationId: string | null }

export function artifactChoices(input: {
  readonly files: readonly ListedArtifact[]
  readonly documents: readonly ChoiceDocument[]
  readonly query?: string
  readonly scope?: ArtifactChoiceScope
  readonly titleOf?: (document: ChoiceDocument) => string
}): ArtifactChoice[] {
  const scope = input.scope ?? 'account'
  const query = input.query ?? ''
  const files = input.files
  const rows = [
    ...files.map((entry, index) => fileRow(entry, index)),
    ...input.documents
      .filter((document) => includeDocument(document, scope))
      .map((document) => documentRow(document, files, input.titleOf)),
  ]
  rows.sort((left, right) => newestFirst(left.choice, right.choice))
  return rows.filter((row) => matches(query, row.fields)).map((row) => row.choice)
}

type Built = { readonly choice: ArtifactChoice; readonly fields: readonly string[] }

function includeDocument(document: ChoiceDocument, scope: ArtifactChoiceScope): boolean {
  if (document.trashedAt !== null) return false
  if (scope === 'account') return true
  if (!scope.conversationId) return false
  return document.conversation === scope.conversationId
}

function fileRow(entry: ListedArtifact, index: number): Built {
  const title = nfc(entry.name)
  return {
    choice: {
      kind: 'file',
      id: `file:${String(index)}:${entry.message}:${entry.media}`,
      title,
      detail: `${entry.conversationTitle} · ${entry.time.slice(0, 10)}`,
      time: entry.time,
      entry,
    },
    fields: [title, entry.conversationTitle],
  }
}

function documentRow(
  document: ChoiceDocument,
  files: readonly ListedArtifact[],
  titleOf: ((document: ChoiceDocument) => string) | undefined,
): Built {
  const title = displayTitle(titleOf ? titleOf(document) : document.title)
  const kind = document.kind === 'collection' ? t('artifacts.collection') : t('artifacts.document')
  const conversation = conversationLabel(document.conversation, files)
  const date = document.updated.slice(0, 10)
  const detail = conversation
    ? t('artifacts.choice.detailInChat', { kind, conversation, date })
    : t('artifacts.choice.detail', { kind, date })
  const name = document.name ? nfc(document.name) : ''
  return {
    choice: {
      kind: 'document',
      id: `document:${document.id}`,
      title,
      detail,
      time: document.updated,
      documentId: document.id,
    },
    fields: conversation ? [title, name, conversation] : [title, name],
  }
}

function displayTitle(value: string): string {
  const title = nfc(value).trim()
  return title === '' ? t('artifacts.untitled') : title
}

function conversationLabel(
  conversation: string | null | undefined,
  files: readonly ListedArtifact[],
): string | null {
  if (!conversation) return null
  const file = files.find((entry) => entry.conversation === conversation)
  return file ? file.conversationTitle : null
}

function matches(query: string, fields: readonly string[]): boolean {
  const needle = nfc(query.trim()).toLowerCase()
  if (needle === '') return true
  return fields.some((field) => nfc(field).toLowerCase().includes(needle))
}

function newestFirst(left: ArtifactChoice, right: ArtifactChoice): number {
  if (left.time < right.time) return 1
  if (left.time > right.time) return -1
  return 0
}
