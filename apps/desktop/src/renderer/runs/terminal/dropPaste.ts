import { parseLocalFilePath } from '../../../shared/local-files'
import { PASTE_MAX_BYTES } from '../../../shared/media-upload'
import {
  overLimitReason,
  TERMINAL_DROP_MAX_FILES,
  type TerminalDropFile,
  type TerminalDropInput,
} from '../../../shared/terminal-drop'
import { textFromPasteEvent } from './clipboardActions'
import { t } from '../../i18n'

export type PasteFile = File

export type PasteData = {
  readonly files?: ArrayLike<PasteFile> | null
  readonly items?: ArrayLike<{
    readonly kind: string
    readonly type: string
    getAsFile(): PasteFile | null
  }> | null
  getData(type: string): string
}

type ClassifiedPaste =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'files'; readonly files: readonly PasteFile[] }
  | { readonly kind: 'paths'; readonly paths: readonly string[] }
  | { readonly kind: 'empty' }

function listedFiles(data: PasteData): PasteFile[] {
  const fromList = data.files ? Array.from(data.files) : []
  if (fromList.length > 0) return fromList
  if (!data.items) return []
  const files: PasteFile[] = []
  for (const item of Array.from(data.items)) {
    if (item.kind !== 'file') continue
    const file = item.getAsFile()
    if (file) files.push(file)
  }
  return files
}

function fileUris(data: PasteData): string[] {
  let raw = ''
  try {
    raw = data.getData('text/uri-list') || data.getData('public.file-url')
  } catch {
    return []
  }
  const paths: string[] = []
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (trimmed === '' || trimmed.startsWith('#')) continue
    const path = parseLocalFilePath(trimmed)
    if (path) paths.push(path)
  }
  return paths
}

export function classifyPaste(data: PasteData | null): ClassifiedPaste {
  if (!data) return { kind: 'empty' }
  const files = listedFiles(data)
  if (files.length > 0) return { kind: 'files', files }
  const paths = fileUris(data)
  if (paths.length > 0) return { kind: 'paths', paths }
  const text = textFromPasteEvent({ clipboardData: data as ClipboardEvent['clipboardData'] })
  if (text) return { kind: 'text', text }
  return { kind: 'empty' }
}

function isImage(file: PasteFile): boolean {
  return file.type.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp)$/i.test(file.name)
}

export async function filesToDropInput(
  files: readonly PasteFile[],
  pathForFile: (file: PasteFile) => string | null,
): Promise<{ input: TerminalDropInput; reason: string | null }> {
  const paths: string[] = []
  const loose: TerminalDropFile[] = []
  const tooBig: string[] = []
  const accepted = files.slice(0, TERMINAL_DROP_MAX_FILES)
  const overflow = files.slice(TERMINAL_DROP_MAX_FILES)
  for (const file of accepted) {
    const path = pathForFile(file)
    if (path) {
      paths.push(path)
      continue
    }
    const name = file.name || (isImage(file) ? 'paste.png' : 'pasted-file')
    if (file.size > PASTE_MAX_BYTES) {
      tooBig.push(name)
      continue
    }
    loose.push({
      name,
      bytes: new Uint8Array(await file.arrayBuffer()),
      png: isImage(file),
    })
  }
  const reasons = [
    tooBig.length > 0 ? overLimitReason(tooBig, PASTE_MAX_BYTES) : '',
    overflow.length > 0 ? t('runs.drop.tooMany', { count: TERMINAL_DROP_MAX_FILES }) : '',
  ].filter((reason) => reason !== '')
  return {
    input: { paths, files: loose },
    reason: reasons.length > 0 ? reasons.join(' ') : null,
  }
}
