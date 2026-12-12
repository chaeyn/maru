import { formatStamp } from '../../assistant/timeline'
import type { DocumentSaveLevel, DocumentsBackup } from '../../../shared/documents'
import { t } from '../../i18n'

const BACKUP_STALE_MS = 48 * 60 * 60 * 1000
const REVISION_MS = 30 * 24 * 60 * 60 * 1000

export function savePlaceName(platform: string): string {
  return platform === 'darwin' ? t('artifacts.save.thisMac') : t('artifacts.save.thisComputer')
}

type HeaderInput = {
  readonly place: string
  readonly pending: number
  readonly offline: boolean
  readonly level: DocumentSaveLevel
  readonly backup: DocumentsBackup
  readonly now: number
}

type HeaderCopy = {
  readonly state: string
  readonly lines: readonly string[]
}

export function documentHeader(input: HeaderInput): HeaderCopy {
  const lines: string[] = []
  if (input.offline) lines.push(t('artifacts.save.offlineWaiting', { count: input.pending }))
  if (input.backup.sameDisk === true) lines.push(t('artifacts.save.sameDisk'))
  if (input.backup.at !== null && backupAge(input.backup.at, input.now) > BACKUP_STALE_MS) {
    lines.push(t('artifacts.save.notBackedUp', { when: formatWhen(input.backup.at, input.now) }))
  }
  return { state: stateLabel(input), lines }
}

function stateLabel(input: HeaderInput): string {
  if (input.level === 'device') return t('artifacts.save.savedOn', { place: input.place })
  if (input.level === 'backed-up' && input.backup.at !== null) {
    return t('artifacts.save.backedUp', { when: formatWhen(input.backup.at, input.now) })
  }
  return t('artifacts.save.savedOnServer')
}

export function revisionIsCurrent(created: string, now: number): boolean {
  const at = Date.parse(created)
  if (Number.isNaN(at)) return false
  return now - at >= 0 && now - at < REVISION_MS
}

export function formatWhen(at: string, now: number): string {
  const parsed = Date.parse(at)
  if (Number.isNaN(parsed)) return at
  return formatStamp(parsed, now)
}

function backupAge(at: string, now: number): number {
  const parsed = Date.parse(at)
  if (Number.isNaN(parsed)) return 0
  return now - parsed
}
