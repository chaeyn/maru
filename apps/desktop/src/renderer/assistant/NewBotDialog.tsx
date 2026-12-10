import { useEffect, useRef, useState } from 'react'
import { AVATAR_IDS, type AvatarId } from '../../shared/bot-appearance'
import { NO_NEW_BOT_MODELS, type NewBotModels } from '../../shared/model-chains'
import { botAppearanceStore } from './botAppearance'
import { BotFormDialog } from './BotFormDialog'
import { ChoiceMenu } from './ChatControls'
import { useAssistant } from './context'
import { useT } from '../i18n'
import { DEFAULT_STARTER_TEMPLATE, STARTER_TEMPLATES } from '../../shared/starter-tasks'

const BLANK = ''

export function NewBotDialog({ onClose }: { onClose(): void }) {
  const t = useT()
  const { store } = useAssistant()
  const busyRef = useRef(false)
  const [name, setName] = useState('')
  const [avatarId, setAvatarId] = useState<AvatarId>(AVATAR_IDS[0])
  const [colorSlot, setColorSlot] = useState(1)
  const [busy, setBusy] = useState(false)
  const [models, setModels] = useState<NewBotModels>(NO_NEW_BOT_MODELS)
  const [model, setModel] = useState<string | null>(null)
  const modelPickedRef = useRef(false)
  const [templateId, setTemplateId] = useState<string>(DEFAULT_STARTER_TEMPLATE)
  const template = STARTER_TEMPLATES.find((row) => row.id === templateId) ?? null

  useEffect(() => {
    let live = true
    void store.newBotModels().then((next) => {
      if (!live) return
      setModels(next)
      if (!modelPickedRef.current) setModel(next.suggested)
    })
    return () => {
      live = false
    }
  }, [store])

  const usableModels = models.options.filter((option) => option.unavailable === null)
  const needsModel = usableModels.length > 0 && model === null

  const canSubmit = name.trim().length > 0 && !busy && !needsModel

  const submit = () => {
    const trimmedName = name.trim()
    if (!trimmedName || busyRef.current || needsModel) return
    busyRef.current = true
    setBusy(true)
    const appearance = { avatarId, colorSlot }
    onClose()
    const input = {
      name: trimmedName,
      ...(model ? { model } : {}),
      ...(template ? { template: template.id, title: template.role } : {}),
      greet: template === null,
    }
    void store.createAgent(input).then(async (result) => {
      if (!result.ok) return
      await botAppearanceStore.set(result.agentId, appearance)
      store.dispatch({ type: 'select-agent', agentId: result.agentId })
    })
  }

  return (
    <BotFormDialog
      title={t('sidebar.newBot')}
      nameLabel={t('sidebar.newBot.name')}
      namePlaceholder={t('sidebar.newBot.namePlaceholder')}
      name={name}
      onNameChange={setName}
      avatarId={avatarId}
      onAvatarChange={setAvatarId}
      colorSlot={colorSlot}
      onColorChange={setColorSlot}
      busy={busy}
      canSubmit={canSubmit}
      submitLabel={busy ? t('sidebar.newBot.creating') : t('common.create')}
      onSubmit={submit}
      onClose={onClose}
    >
      <div className="new-bot-model">
        <span className="new-bot-model-label">{t('sidebar.newBot.template')}</span>
        <ChoiceMenu
          name={t('sidebar.newBot.templateFor')}
          availability={{ ok: true }}
          text={template ? t(template.name) : t('sidebar.newBot.templateBlank')}
          items={[
            ...STARTER_TEMPLATES.map((row) => ({ id: row.id, label: t(row.name) })),
            { id: BLANK, label: t('sidebar.newBot.templateBlank') },
          ]}
          value={templateId}
          align="end"
          side="bottom"
          onSelect={setTemplateId}
        />
      </div>
      {models.options.length > 0 ? (
        <div className="new-bot-model">
          <span className="new-bot-model-label">{t('sidebar.newBot.model')}</span>
          <ChoiceMenu
            name={t('sidebar.newBot.modelFor')}
            text={
              models.options.find((option) => option.ref === model)?.name ??
              t('sidebar.newBot.pickModel')
            }
            tone={needsModel ? 'warning' : undefined}
            availability={
              usableModels.length > 0
                ? { ok: true }
                : {
                    ok: false,
                    reason: t('sidebar.newBot.noModelAccount'),
                  }
            }
            items={models.options.map((option) => ({
              id: option.ref,
              label: option.name,
              disabledReason: option.unavailable,
              ...(option.group ? { group: option.group } : {}),
            }))}
            value={model ?? ''}
            align="end"
            side="bottom"
            onSelect={(ref) => {
              modelPickedRef.current = true
              setModel(ref)
            }}
          />
        </div>
      ) : null}
    </BotFormDialog>
  )
}
