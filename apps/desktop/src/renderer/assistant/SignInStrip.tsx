import { useState } from 'react'
import { deviceActionInput } from '../../shared/provider-rows'
import {
  signInRowView,
  engineCliName,
  onDeviceStepText,
  subscriptionEngineSpec,
  type SubscriptionDeviceState,
  type SubscriptionsApi,
} from '../../shared/subscriptions'
import { useT } from '../i18n'
import { showToast } from './toasts'
import './models-page.css'

export function SignInStrip({
  device,
  api,
}: {
  device: SubscriptionDeviceState
  api: SubscriptionsApi
}) {
  const t = useT()
  const view = signInRowView(device.signIn?.phase ?? null)
  const input = deviceActionInput(device)
  const [code, setCode] = useState('')
  const [copied, setCopied] = useState(false)
  const [checking, setChecking] = useState(false)
  const phase = device.signIn?.phase ?? null
  const copyCommand = (command: string) => {
    void navigator.clipboard?.writeText(command).then(
      () => setCopied(true),
      () => undefined,
    )
  }
  if (phase?.phase === 'on-device') {
    const engine = device.engine ?? 'claude'
    const command = phase.command
    return (
      <div className="models-signin">
        <span className="models-signin-message">
          {phase.message ?? onDeviceStepText(engine, device.deviceName)}
        </span>
        {command ? (
          <code
            className="models-signin-command"
            aria-label={t('models.subs.commandFor', { device: device.deviceName })}
          >
            {command}
          </code>
        ) : null}
        {command ? (
          <button type="button" className="text-button" onClick={() => copyCommand(command)}>
            {copied ? t('common.copied') : t('models.signIn.copyCommand')}
          </button>
        ) : null}
        {subscriptionEngineSpec(engine).reportsStatus ? (
          <button
            type="button"
            className="text-button"
            data-variant="primary"
            disabled={checking}
            onClick={() => {
              setChecking(true)
              void api
                .check(input)
                .then((result) => {
                  if (!result.ok) showToast(result.error, undefined, { tone: 'error' })
                })
                .finally(() => setChecking(false))
            }}
          >
            {t('models.subs.checkAgain')}
          </button>
        ) : null}
        <button
          type="button"
          className="text-button"
          data-variant="ghost"
          onClick={() => void api.cancel(input)}
        >
          {t('common.cancel')}
        </button>
      </div>
    )
  }
  if (phase?.phase === 'not-installed') {
    const label = engineCliName(device.engine ?? 'claude')
    return (
      <div className="models-signin models-signin-missing">
        <span className="models-signin-message">
          {t('models.signIn.notInstalledOn', { engine: label, device: device.deviceName })}
        </span>
        {phase.failure ? (
          <span className="models-signin-failure" role="alert">
            {phase.failure.text}
            {phase.failure.url ? (
              <>
                {' '}
                <a
                  className="link-button"
                  href={phase.failure.url}
                  target="_blank"
                  rel="noreferrer"
                >
                  {t('models.signIn.installPage')}
                </a>
              </>
            ) : null}
          </span>
        ) : null}
        {phase.command ? <code className="models-signin-command">{phase.command}</code> : null}
        {phase.details ? (
          <details className="models-signin-details">
            <summary>{t('models.signIn.details')}</summary>
            <code>{phase.details}</code>
          </details>
        ) : null}
        {phase.command ? (
          <>
            <button
              type="button"
              className="text-button"
              data-variant="primary"
              onClick={() => void api.signIn({ ...input, intent: 'install' })}
            >
              {t('models.signIn.install')}
            </button>
            <button
              type="button"
              className="text-button"
              onClick={() => copyCommand(phase.command ?? '')}
            >
              {copied ? t('common.copied') : t('models.signIn.copyCommand')}
            </button>
          </>
        ) : null}
        <button
          type="button"
          className="text-button"
          data-variant="ghost"
          onClick={() => void api.cancel(input)}
        >
          {t('common.cancel')}
        </button>
      </div>
    )
  }
  return (
    <div className="models-signin">
      {view.message ? (
        <span className="models-signin-message">{view.message}</span>
      ) : (
        <span>{view.text}</span>
      )}
      {view.url ? (
        <a className="link-button" href={view.url} target="_blank" rel="noreferrer">
          {t('models.openPage')}
        </a>
      ) : null}
      {view.code ? <span>{view.code}</span> : null}
      {view.panel === 'code' ? (
        <form
          className="models-signin-form"
          onSubmit={(event) => {
            event.preventDefault()
            void api.submitCode({ ...input, code })
          }}
        >
          <input
            aria-label={t('models.signInCodeFor', { device: device.deviceName })}
            value={code}
            onChange={(event) => setCode(event.target.value)}
          />
          <button type="submit">{t('common.continue')}</button>
        </form>
      ) : null}
      <button type="button" onClick={() => void api.cancel(input)}>
        {t('common.cancel')}
      </button>
    </div>
  )
}
