import * as Dialog from '@radix-ui/react-dialog'
import { lazy, Suspense, useState } from 'react'
import type { MemoryApi, MemoryFile } from '../../shared/memory'
import { useT } from '../i18n'
import { usePortalContainer } from './context'
import { appendMemoryHistory } from './memoryPrefs'

const Markdown = lazy(() => import('./Markdown').then((mod) => ({ default: mod.Markdown })))

export function ConfirmDelete({
  title,
  path,
  confirmWord,
  extraCodeAck,
  busy,
  onCancel,
  onConfirm,
}: {
  title: string
  path?: string
  confirmWord: string
  extraCodeAck?: boolean
  busy: boolean
  onCancel(): void
  onConfirm(): void
}) {
  const t = useT()
  const container = usePortalContainer()
  const [typed, setTyped] = useState('')
  const [codeAck, setCodeAck] = useState(false)
  const ready =
    typed.trim().toLowerCase() === confirmWord.toLowerCase() && (!extraCodeAck || codeAck)
  const [typeBefore, typeAfter] = t('memory.confirm.type').split('{word}')
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onCancel()}>
      <Dialog.Portal container={container}>
        <Dialog.Overlay className="scrim" data-align="center">
          <Dialog.Content className="confirm-dialog memory-confirm-dialog">
            <Dialog.Title className="confirm-dialog-title memory-dialog-name">{title}</Dialog.Title>
            {path && <code className="memory-confirm-path">{path}</code>}
            <Dialog.Description className="confirm-dialog-description">
              {typeBefore}
              <strong className="memory-dialog-name">{confirmWord}</strong>
              {typeAfter}
            </Dialog.Description>
            {extraCodeAck && (
              <label className="memory-confirm-check">
                <input
                  type="checkbox"
                  checked={codeAck}
                  onChange={(event) => setCodeAck(event.target.checked)}
                />
                <span>{t('memory.confirm.codeAck')}</span>
              </label>
            )}
            <input
              className="text-input memory-confirm-input"
              aria-label={t('memory.confirm.typeLabel', { word: confirmWord })}
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              autoComplete="off"
              spellCheck={false}
            />
            <div className="confirm-dialog-actions">
              <button type="button" className="text-button" onClick={onCancel} disabled={busy}>
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="text-button"
                data-variant="danger"
                disabled={!ready || busy}
                onClick={onConfirm}
              >
                {t('common.delete')}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

export function ItemEditor({
  api,
  agentId,
  file,
  canWrite,
  onClose,
  onSaved,
}: {
  api: MemoryApi
  agentId: string
  file: MemoryFile
  canWrite: boolean
  onClose(): void
  onSaved(file: MemoryFile): void
}) {
  const t = useT()
  const container = usePortalContainer()
  const [content, setContent] = useState(file.content)
  const [mode, setMode] = useState<'edit' | 'preview'>('preview')
  const [status, setStatus] = useState<{ text: string; failed: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const dirty = content !== file.content

  const save = async () => {
    if (!canWrite) return
    setBusy(true)
    setStatus(null)
    const previous = file.content
    const previousHash = file.hash
    const result = await api.save({
      agentId,
      name: file.name,
      content,
      expectedHash: file.hash,
    })
    setBusy(false)
    if (result.ok) {
      appendMemoryHistory({
        id: `hist-${Date.now()}`,
        at: Date.now(),
        agentId,
        name: file.name,
        type: file.memoryType ?? 'facts',
        action: 'save',
        source: 'user',
        previousContent: previous,
        previousHash,
      })
      onSaved(result.file)
      setStatus({ text: t('memory.saved'), failed: false })
      return
    }
    if (result.code === 'conflict') {
      onSaved(result.file)
      setContent(result.file.content)
      setStatus({
        text: t('memory.conflictReloaded'),
        failed: true,
      })
      return
    }
    setStatus({ text: t('memory.notSaved', { reason: result.reason }), failed: true })
  }

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal container={container}>
        <Dialog.Overlay className="scrim" data-align="center">
          <Dialog.Content className="memory-editor-dialog" aria-describedby={undefined}>
            <header className="memory-editor-header">
              <Dialog.Title className="memory-dialog-title memory-dialog-name">
                {file.name}
              </Dialog.Title>
              <div className="filter-chips" role="group" aria-label={t('memory.viewMode')}>
                <button
                  type="button"
                  className="filter-chip"
                  aria-pressed={mode === 'edit'}
                  disabled={!canWrite}
                  onClick={() => setMode('edit')}
                >
                  {t('common.edit')}
                </button>
                <button
                  type="button"
                  className="filter-chip"
                  aria-pressed={mode === 'preview'}
                  onClick={() => setMode('preview')}
                >
                  {t('memory.preview')}
                </button>
              </div>
            </header>
            {mode === 'edit' ? (
              <textarea
                className="memory-editor"
                aria-label={t('memory.editName', { name: file.name })}
                value={content}
                onChange={(event) => setContent(event.target.value)}
                spellCheck={false}
              />
            ) : (
              <div className="memory-preview">
                <Suspense fallback={<p className="runs-note">{t('memory.loadingPreview')}</p>}>
                  <Markdown text={content || `_${t('memory.empty')}_`} />
                </Suspense>
              </div>
            )}
            {status && (
              <p className="memory-dialog-status" role={status.failed ? 'alert' : 'status'}>
                {status.text}
              </p>
            )}
            <div className="memory-dialog-actions">
              <button type="button" className="text-button" onClick={onClose}>
                {t('common.close')}
              </button>
              {canWrite && (
                <button
                  type="button"
                  className="text-button"
                  data-variant="primary"
                  disabled={!dirty || busy}
                  onClick={() => void save()}
                >
                  {t('common.save')}
                </button>
              )}
            </div>
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
