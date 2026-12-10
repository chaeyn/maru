import { useEffect, useState } from 'react'
import {
  AGENT_LABELS,
  LOCAL_MODEL_KEY,
  localModelAccountId,
  NO_FIRST_RUN_DETECTION,
  type FirstRunApi,
  type FirstRunDetection,
  type LocalModelHost,
} from '../../shared/first-run'
import type { SubscriptionsApi } from '../../shared/subscriptions'
import { useT } from '../i18n'

type Props = {
  api: FirstRunApi | null
  subscriptions: SubscriptionsApi | null
  serverId: string | null
  accountReady: boolean
  onOpenImport(): void
}

function LocalModelOffer({
  host,
  subscriptions,
  serverId,
}: {
  host: LocalModelHost
  subscriptions: SubscriptionsApi
  serverId: string
}) {
  const t = useT()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const params = { host: host.label, model: host.model }
  const use = async () => {
    setBusy(true)
    setError(null)
    const id = localModelAccountId(host.id)
    const added = await subscriptions.add({
      serverId,
      kind: 'api-key',
      id,
      label: host.label,
      provider: 'openai-compatible',
      apiKey: LOCAL_MODEL_KEY,
      baseUrl: host.baseUrl,
    })
    const tested = added.ok ? await subscriptions.test({ serverId, accountId: id }) : added
    setBusy(false)
    if (!tested.ok) setError(tested.error)
  }
  return (
    <div className="get-started-offer" data-offer="local-model">
      <span className="get-started-title">{t('sidebar.getStarted.local.title')}</span>
      <span className="get-started-detail">{t('sidebar.getStarted.local.detail', params)}</span>
      <div className="get-started-actions">
        <button
          type="button"
          className="text-button"
          data-variant="primary"
          disabled={busy}
          onClick={() => void use()}
        >
          {busy
            ? t('sidebar.getStarted.local.adding')
            : t('sidebar.getStarted.local.use', { host: host.label })}
        </button>
      </div>
      {error ? (
        <p className="get-started-error" role="alert">
          {t('sidebar.getStarted.local.failed', { host: host.label, error })}
        </p>
      ) : null}
    </div>
  )
}

export function FirstRunOffers({
  api,
  subscriptions,
  serverId,
  accountReady,
  onOpenImport,
}: Props) {
  const t = useT()
  const [found, setFound] = useState<FirstRunDetection>(NO_FIRST_RUN_DETECTION)
  const [importHidden, setImportHidden] = useState(false)
  useEffect(() => {
    if (!api) return
    let live = true
    void api.detect().then(
      (next) => live && setFound(next),
      () => undefined,
    )
    return () => {
      live = false
    }
  }, [api])
  const host = !accountReady && subscriptions && serverId ? found.localModels[0] : undefined
  const showImport = found.agents.length > 0 && !importHidden
  if (!host && !showImport) return null
  return (
    <div className="get-started-offers">
      {host && subscriptions && serverId ? (
        <LocalModelOffer
          key={host.id}
          host={host}
          subscriptions={subscriptions}
          serverId={serverId}
        />
      ) : null}
      {showImport ? (
        <div className="get-started-offer" data-offer="import">
          <span className="get-started-title">
            {t('sidebar.getStarted.import.title', {
              sources: found.agents.map((agent) => AGENT_LABELS[agent]).join(', '),
            })}
          </span>
          <span className="get-started-detail">{t('sidebar.getStarted.import.detail')}</span>
          <div className="get-started-actions">
            <button type="button" className="text-button" onClick={onOpenImport}>
              {t('sidebar.getStarted.import.choose')}
            </button>
            <button type="button" className="link-button" onClick={() => setImportHidden(true)}>
              {t('sidebar.getStarted.import.later')}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
