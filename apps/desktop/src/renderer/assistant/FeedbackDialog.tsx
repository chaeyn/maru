import * as Collapsible from '@radix-ui/react-collapsible'
import * as Dialog from '@radix-ui/react-dialog'
import { useId, useState } from 'react'
import {
  FEEDBACK_TEXT_MAX,
  feedbackVersionLines,
  type FeedbackApi,
  type FeedbackDraft,
  type FeedbackResult,
} from '../../shared/feedback'
import { useT } from '../i18n'
import { usePortalContainer } from './context'
import { Icon } from './icons'
import { showToast } from './toasts'
import './feedback-dialog.css'

type Props = {
  draft: FeedbackDraft
  api: FeedbackApi
  onClose(): void
}

function folderName(path: string): string {
  return path.split(/[\\/]/).findLast((part) => part !== '') ?? path
}

export function FeedbackDialog({ draft, api, onClose }: Props) {
  const t = useT()
  const container = usePortalContainer()
  const textId = useId()
  const [text, setText] = useState('')
  const [logs, setLogs] = useState(true)
  const [screenshot, setScreenshot] = useState(draft.screenshot !== null)
  const [sending, setSending] = useState(false)
  const canSend = text.trim() !== '' && !sending

  const send = async () => {
    if (!canSend) return
    setSending(true)
    let result: FeedbackResult
    try {
      result = await api.send({ draft: draft.id, text, logs, screenshot })
    } catch (error) {
      result = { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
    if (result.ok) {
      onClose()
      showToast(t('feedback.saved', { folder: folderName(result.folder) }))
      return
    }
    setSending(false)
    showToast(t('feedback.failed', { error: result.error }), undefined, { tone: 'error' })
  }

  return (
    <Dialog.Root open onOpenChange={(open) => !open && !sending && onClose()}>
      <Dialog.Portal container={container}>
        <Dialog.Overlay className="scrim" data-align="center" />
        <Dialog.Content className="schedule-editor-dialog feedback-dialog">
          <Dialog.Title className="schedule-editor-dialog-title">
            {t('feedback.title')}
          </Dialog.Title>
          <Dialog.Description className="schedule-editor-dialog-description">
            {t('feedback.description')}
          </Dialog.Description>
          <div className="feedback-dialog-fields">
            <label className="edit-agent-field" htmlFor={textId}>
              <span className="edit-agent-label">{t('feedback.text')}</span>
              <textarea
                id={textId}
                className="edit-agent-input feedback-dialog-text"
                rows={4}
                maxLength={FEEDBACK_TEXT_MAX}
                placeholder={t('feedback.textPlaceholder')}
                value={text}
                disabled={sending}
                onChange={(event) => setText(event.target.value)}
              />
            </label>
            <label className="feedback-dialog-check">
              <input
                type="checkbox"
                checked={logs}
                disabled={sending}
                onChange={(event) => setLogs(event.target.checked)}
              />
              {t('feedback.logs')}
            </label>
            <label className="feedback-dialog-check">
              <input
                type="checkbox"
                checked={screenshot}
                disabled={sending || draft.screenshot === null}
                onChange={(event) => setScreenshot(event.target.checked)}
              />
              {t('feedback.screenshot')}
            </label>
            <Collapsible.Root>
              <Collapsible.Trigger className="feedback-preview-toggle">
                <Icon name="chevronRight" />
                {t('feedback.preview')}
              </Collapsible.Trigger>
              <Collapsible.Content className="feedback-preview-body">
                <section>
                  <h3 className="feedback-preview-title">{t('feedback.preview.versions')}</h3>
                  <pre className="feedback-preview-log">
                    {feedbackVersionLines(draft.versions).join('\n')}
                  </pre>
                </section>
                {logs && draft.logs.length === 0 && (
                  <p className="feedback-preview-note">{t('feedback.preview.noLogs')}</p>
                )}
                {logs &&
                  draft.logs.map((log) => (
                    <section key={log.name}>
                      <h3 className="feedback-preview-title">{log.name}</h3>
                      <pre className="feedback-preview-log">{log.text}</pre>
                    </section>
                  ))}
                {screenshot && draft.screenshot && (
                  <img
                    className="feedback-preview-shot"
                    src={draft.screenshot}
                    alt={t('feedback.preview.screenshotAlt')}
                  />
                )}
              </Collapsible.Content>
            </Collapsible.Root>
          </div>
          <div className="schedule-editor-dialog-actions">
            <Dialog.Close asChild>
              <button type="button" className="text-button" disabled={sending}>
                {t('common.cancel')}
              </button>
            </Dialog.Close>
            <button
              type="button"
              className="text-button"
              data-variant="primary"
              disabled={!canSend}
              onClick={() => void send()}
            >
              {sending ? t('feedback.sending') : t('feedback.send')}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
