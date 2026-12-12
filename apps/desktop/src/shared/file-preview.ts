import { isArtifactMediaId } from './artifacts'

export type FilePreviewKind =
  'pdf' | 'text' | 'csv' | 'json' | 'office' | 'image' | 'audio' | 'video' | 'none'

export const FILE_PREVIEW_PDF_MAX_BYTES = 64 * 1024 * 1024

export const FILE_PREVIEW_TEXT_MAX_BYTES = 5 * 1024 * 1024

export const FILE_PREVIEW_OFFICE_MAX_BYTES = 32 * 1024 * 1024

const FILE_PREVIEW_IMAGE_MAX_BYTES = 64 * 1024 * 1024

export const FILE_PREVIEW_MEDIA_MAX_BYTES = 256 * 1024 * 1024

export const FILE_PREVIEW_READ_MAX_BYTES = FILE_PREVIEW_MEDIA_MAX_BYTES

const FILE_PREVIEW_REF_PREFIX = 'attachment:'

export type FilePreviewTarget = {
  readonly mediaId: string
  readonly name: string
  readonly mimeType: string
  readonly size: number
}

export type FilePreview =
  | { readonly kind: Exclude<FilePreviewKind, 'none'> }
  | { readonly kind: 'none'; readonly reason: 'type' | 'too-large' }

const TEXT_EXT =
  /\.(?:txt|text|log|ini|cfg|conf|env|properties|ya?ml|toml|xml|plist|css|scss|sass|less|js|mjs|cjs|jsx|ts|mts|cts|tsx|py|rb|go|rs|java|kt|kts|swift|c|h|cc|cpp|hpp|cs|php|pl|lua|r|sql|sh|bash|zsh|fish|ps1|bat|dockerfile|makefile|gradle|vue|svelte|diff|patch|tex|srt|vtt|jsonl|ndjson)$/i

const TEXT_MIME = new Set([
  'application/xml',
  'application/x-yaml',
  'application/yaml',
  'application/toml',
  'application/javascript',
  'application/x-javascript',
  'application/typescript',
  'application/x-sh',
  'application/sql',
  'application/x-httpd-php',
])

const OFFICE_EXT = /\.(?:hwp|hwpx|docx|xlsx|pptx)$/i

const OFFICE_MIME = new Set([
  'application/x-hwp',
  'application/haansofthwp',
  'application/vnd.hancom.hwp',
  'application/hwp+zip',
  'application/vnd.hancom.hwpx',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
])

const IMAGE_EXT = /\.(?:png|jpe?g|gif|webp|avif|bmp|ico)$/i

const IMAGE_MIME = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/avif',
  'image/bmp',
  'image/x-icon',
  'image/vnd.microsoft.icon',
])

const AUDIO_EXT = /\.(?:mp3|m4a|aac|wav|oga|ogg|opus|flac)$/i

const VIDEO_EXT = /\.(?:mp4|m4v|webm|mov|ogv)$/i

function baseMime(mimeType: string): string {
  return (mimeType.split(';')[0] ?? '').trim().toLowerCase()
}

export function filePreviewKindOf(file: {
  readonly name: string
  readonly mimeType: string
}): FilePreviewKind {
  const mime = baseMime(file.mimeType)
  const name = file.name.trim()
  if (mime === 'application/pdf' || /\.pdf$/i.test(name)) return 'pdf'
  if (mime === 'text/csv' || mime === 'text/tab-separated-values' || /\.(?:csv|tsv)$/i.test(name)) {
    return 'csv'
  }
  if (mime === 'application/json' || mime.endsWith('+json') || /\.(?:json|geojson)$/i.test(name))
    return 'json'
  if (OFFICE_EXT.test(name)) return 'office'
  if (TEXT_EXT.test(name) || /^(?:dockerfile|makefile|readme)$/i.test(name)) return 'text'
  if (IMAGE_EXT.test(name)) return 'image'
  if (VIDEO_EXT.test(name)) return 'video'
  if (AUDIO_EXT.test(name)) return 'audio'
  if (OFFICE_MIME.has(mime)) return 'office'
  if (IMAGE_MIME.has(mime)) return 'image'
  if (mime.startsWith('video/')) return 'video'
  if (mime.startsWith('audio/')) return 'audio'
  if (mime.startsWith('text/') || TEXT_MIME.has(mime)) return 'text'
  return 'none'
}

export function filePreviewMaxBytes(kind: FilePreviewKind): number {
  switch (kind) {
    case 'pdf':
      return FILE_PREVIEW_PDF_MAX_BYTES
    case 'office':
      return FILE_PREVIEW_OFFICE_MAX_BYTES
    case 'image':
      return FILE_PREVIEW_IMAGE_MAX_BYTES
    case 'audio':
    case 'video':
      return FILE_PREVIEW_MEDIA_MAX_BYTES
    default:
      return FILE_PREVIEW_TEXT_MAX_BYTES
  }
}

export function filePreviewOf(file: {
  readonly name: string
  readonly mimeType: string
  readonly size: number
}): FilePreview {
  const kind = filePreviewKindOf(file)
  if (kind === 'none') return { kind: 'none', reason: 'type' }
  if (file.size > filePreviewMaxBytes(kind)) return { kind: 'none', reason: 'too-large' }
  return { kind }
}

export function filePreviewRef(target: FilePreviewTarget): string {
  const params = new URLSearchParams({
    name: target.name,
    type: target.mimeType,
    size: String(Math.max(0, Math.floor(target.size))),
  })
  return `${FILE_PREVIEW_REF_PREFIX}${target.mediaId}?${params.toString()}`
}

export function filePreviewTargetFromRef(ref: string | null): FilePreviewTarget | null {
  if (ref === null || !ref.startsWith(FILE_PREVIEW_REF_PREFIX)) return null
  const rest = ref.slice(FILE_PREVIEW_REF_PREFIX.length)
  const query = rest.indexOf('?')
  const mediaId = query === -1 ? rest : rest.slice(0, query)
  if (!isArtifactMediaId(mediaId)) return null
  const params = new URLSearchParams(query === -1 ? '' : rest.slice(query + 1))
  const size = Number(params.get('size') ?? '0')
  return {
    mediaId,
    name: params.get('name')?.trim() || mediaId.slice(0, 12),
    mimeType: params.get('type') ?? '',
    size: Number.isFinite(size) && size > 0 ? Math.floor(size) : 0,
  }
}
