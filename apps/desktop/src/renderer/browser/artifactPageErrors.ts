export type ArtifactPageErrorKind = 'exception' | 'rejection' | 'console' | 'load'

export type ArtifactPageError = {
  readonly kind: ArtifactPageErrorKind
  readonly text: string
}

export const MAX_PAGE_ERRORS = 20
export const MAX_PAGE_ERROR_CHARS = 500

type ArtifactPageErrors = {
  add(kind: ArtifactPageErrorKind, text: string): void
  clear(): void
  list(): readonly ArtifactPageError[]
}

export function createArtifactPageErrors(): ArtifactPageErrors {
  let items: readonly ArtifactPageError[] = []
  return {
    add(kind, text) {
      const trimmed = text.trim()
      if (!trimmed) return
      const cut =
        trimmed.length > MAX_PAGE_ERROR_CHARS
          ? `${trimmed.slice(0, MAX_PAGE_ERROR_CHARS - 1)}…`
          : trimmed
      items = [...items, { kind, text: cut }].slice(-MAX_PAGE_ERRORS)
    },
    clear() {
      if (items.length > 0) items = []
    },
    list() {
      return items
    },
  }
}

export function pageErrorKind(message: string): ArtifactPageErrorKind {
  if (message.startsWith('Uncaught (in promise)')) return 'rejection'
  if (message.startsWith('Uncaught ')) return 'exception'
  return 'console'
}
