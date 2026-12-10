import * as Dialog from '@radix-ui/react-dialog'
import { GUIDES_URL } from '../../shared/app-menu'
import { documentShortcutLabel, quickChatShortcutLabel } from '../appShortcuts'
import { useT } from '../i18n'
import { paneShortcutLabels } from '../workspace/workspaceKeys'
import { botShortcutLabel, usePortalContainer } from './context'
import './help-dialogs.css'

type Row = { readonly label: string; readonly keys: string }
type Group = { readonly title: string; readonly rows: readonly Row[] }
type Translate = ReturnType<typeof useT>

function shortcutGroups(platform: string, t: Translate): readonly Group[] {
  const mac = platform === 'darwin'
  const pane = paneShortcutLabels(platform)
  return [
    {
      title: t('help.shortcuts.app'),
      rows: [
        { label: t('help.shortcuts.palette'), keys: mac ? '⌘K' : 'Ctrl+K' },
        { label: t('help.shortcuts.settings'), keys: mac ? '⌘,' : 'Ctrl+,' },
        { label: t('help.shortcuts.quickChat'), keys: quickChatShortcutLabel(platform) },
        {
          label: t('help.shortcuts.newDocument'),
          keys: documentShortcutLabel('new-document', platform),
        },
        {
          label: t('help.shortcuts.searchDocuments'),
          keys: documentShortcutLabel('search-documents', platform),
        },
        { label: t('help.shortcuts.openBot'), keys: `${botShortcutLabel(platform, 1)}–8` },
      ],
    },
    {
      title: t('help.shortcuts.workspace'),
      rows: [
        { label: t('help.shortcuts.newTab'), keys: pane.newTab },
        { label: t('help.shortcuts.closeTab'), keys: pane.close },
        { label: t('help.shortcuts.reopenTab'), keys: pane.reopenClosedTab },
        { label: t('help.shortcuts.nextTab'), keys: pane.nextTab },
        { label: t('help.shortcuts.previousTab'), keys: pane.previousTab },
        { label: t('help.shortcuts.splitRight'), keys: pane.splitRight },
        { label: t('help.shortcuts.splitDown'), keys: pane.splitDown },
        { label: t('help.shortcuts.maximize'), keys: pane.maximize },
        { label: t('help.shortcuts.popOut'), keys: pane.popOut },
      ],
    },
  ]
}

export function ShortcutsDialog({ platform, onClose }: { platform: string; onClose(): void }) {
  const t = useT()
  const container = usePortalContainer()
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal container={container}>
        <Dialog.Overlay className="scrim" data-align="center" />
        <Dialog.Content className="schedule-editor-dialog help-dialog">
          <Dialog.Title className="schedule-editor-dialog-title">
            {t('help.shortcuts.title')}
          </Dialog.Title>
          <Dialog.Description className="schedule-editor-dialog-description">
            {t('help.shortcuts.description')}
          </Dialog.Description>
          {shortcutGroups(platform, t).map((group) => (
            <section key={group.title} className="help-dialog-group">
              <h3 className="help-dialog-heading">{group.title}</h3>
              <dl className="help-dialog-rows">
                {group.rows.map((row) => (
                  <div key={row.label} className="help-dialog-row">
                    <dt>{row.label}</dt>
                    <dd>
                      <kbd>{row.keys}</kbd>
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
          <div className="confirm-dialog-actions">
            <Dialog.Close className="text-button" data-variant="primary">
              {t('help.close')}
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

export function WhatsNewDialog({
  version,
  notes,
  onClose,
}: {
  version: string
  notes: string
  onClose(): void
}) {
  const t = useT()
  const container = usePortalContainer()
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal container={container}>
        <Dialog.Overlay className="scrim" data-align="center" />
        <Dialog.Content className="schedule-editor-dialog help-dialog">
          <Dialog.Title className="schedule-editor-dialog-title">
            {t('help.whatsNew.title')}
          </Dialog.Title>
          {version === '' ? null : (
            <p className="help-dialog-version">{t('help.whatsNew.version', { version })}</p>
          )}
          <Dialog.Description className="schedule-editor-dialog-description help-dialog-notes">
            {notes === '' ? t('help.whatsNew.empty') : notes}
          </Dialog.Description>
          <div className="confirm-dialog-actions">
            <a className="text-button" href={GUIDES_URL} target="_blank" rel="noreferrer">
              {t('help.whatsNew.guides')}
            </a>
            <Dialog.Close className="text-button" data-variant="primary">
              {t('help.close')}
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
