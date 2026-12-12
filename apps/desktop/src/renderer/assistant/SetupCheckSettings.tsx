import { displayVersion } from '@chaeyn/maru-protocol'
import { locationDisplayLabel } from '../runs/format'
import * as Dialog from '@radix-ui/react-dialog'
import { useCallback, useEffect, useId, useState } from 'react'
import { LOCAL_LOCATION } from '../../shared/runs'
import type {
  ServerInstallOutcome,
  SetupLocationView,
  SetupServerApi,
  SetupSnapshot,
  SetupToolRowView,
} from '../../shared/setup'
import { usePortalContainer } from './context'
import { createFakeServerInstall, fakeServerInstallMode } from './fakeServerInstall'
import { getStartedApi, reopenGetStarted } from './getStartedPrefs'
import { backgroundNotices, type ToolId } from '../../shared/required-tools'
import { t, useT, type MessageKey } from '../i18n'
import { isFake } from './demoMode'
import { getVaultApi } from '../notes/client'

const TOOL_WHY: Record<ToolId, MessageKey> = {
  tmux: 'system.setup.why.tmux',
}

type Status =
  | { kind: 'loading' }
  | { kind: 'ready'; snapshot: SetupSnapshot }
  | { kind: 'failed'; reason: string }

function ToolRow({
  location,
  row,
  homebrewInstallCommand,
  onChanged,
}: {
  location: SetupLocationView
  row: SetupToolRowView
  homebrewInstallCommand: string
  onChanged(): void
}) {
  const t = useT()
  const [busy, setBusy] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const container = usePortalContainer()
  const titleId = useId()

  const copyTarget = row.needsHomebrew ? homebrewInstallCommand : row.command

  async function copy() {
    if (!copyTarget || !window.maru?.setup) return
    setMessage(null)
    try {
      await window.maru.setup.copy(copyTarget)
      setMessage(t('system.setup.copied'))
    } catch {
      setMessage(t('system.setup.copyFailed'))
    }
  }

  async function install() {
    if (!row.command || !window.maru?.setup) return
    setConfirmOpen(false)
    setBusy(true)
    setMessage(null)
    try {
      const result = await window.maru.setup.install({
        location: location.location,
        command: row.command,
      })
      if (!result.ok) setMessage(result.reason)
      else {
        setMessage(t('system.setup.installedDone'))
        onChanged()
      }
    } catch {
      setMessage(t('system.setup.installFailed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="setup-tool-row" data-present={row.present || undefined}>
      <div className="setup-tool-text">
        <div className="setup-tool-title">
          <span className="settings-row-label">{row.label}</span>
          <span className="setup-tool-badge" data-level={row.level}>
            {row.level === 'required' ? t('system.setup.required') : t('system.setup.optional')}
          </span>
          <span className="setup-tool-badge" data-state={row.present ? 'ok' : 'missing'}>
            {row.present ? t('system.setup.present') : t('system.setup.missing')}
          </span>
        </div>
        <p className="settings-row-description">{t(TOOL_WHY[row.id])}</p>
        {row.needsHomebrew ? (
          <p className="runs-note" role="status">
            {t('system.setup.needsHomebrew', { tool: row.label })}
          </p>
        ) : null}
        {copyTarget ? <pre className="setup-tool-command">{copyTarget}</pre> : null}
        {message ? (
          <p className="runs-note" role="status">
            {message}
          </p>
        ) : null}
      </div>
      <div className="setup-tool-actions">
        {copyTarget ? (
          <button type="button" className="runs-button" onClick={() => void copy()} disabled={busy}>
            {t('system.setup.copyCommand')}
          </button>
        ) : null}
        {row.command && !row.present ? (
          <>
            <button
              type="button"
              className="runs-button runs-button-primary"
              onClick={() => setConfirmOpen(true)}
              disabled={busy}
            >
              {busy ? t('system.setup.installing') : t('system.setup.install')}
            </button>
            <Dialog.Root open={confirmOpen} onOpenChange={setConfirmOpen}>
              <Dialog.Portal container={container}>
                <Dialog.Overlay className="runs-dialog-overlay" />
                <Dialog.Content className="runs-dialog" aria-labelledby={titleId}>
                  <Dialog.Title className="runs-dialog-title" id={titleId}>
                    {t('system.setup.runInstallTitle', {
                      location: locationDisplayLabel(location.location, location.label),
                    })}
                  </Dialog.Title>
                  <Dialog.Description className="runs-dialog-description">
                    {t('system.setup.runInstallDescription', {
                      location: locationDisplayLabel(location.location, location.label),
                    })}
                  </Dialog.Description>
                  <pre className="setup-tool-command">{row.command}</pre>
                  <div className="runs-dialog-actions">
                    <Dialog.Close asChild>
                      <button type="button" className="runs-button">
                        {t('common.cancel')}
                      </button>
                    </Dialog.Close>
                    <button
                      type="button"
                      className="runs-button runs-button-primary"
                      onClick={() => void install()}
                    >
                      Install
                    </button>
                  </div>
                </Dialog.Content>
              </Dialog.Portal>
            </Dialog.Root>
          </>
        ) : null}
      </div>
    </div>
  )
}

const SERVER_INSTALL_COMMAND = 'sh install.sh --server --service'
const LOG_LINES = 8

function resolveServerApi(): SetupServerApi | null {
  const query = new URLSearchParams(window.location.search)
  if (isFake(query.get('fake'))) return createFakeServerInstall(fakeServerInstallMode(query))
  return window.maru?.setup ?? null
}

type ServerRun =
  | { kind: 'idle' }
  | { kind: 'running'; pairOnly: boolean }
  | { kind: 'done'; outcome: ServerInstallOutcome }

function outcomeText(outcome: ServerInstallOutcome): string {
  switch (outcome.kind) {
    case 'paired':
      return outcome.installed
        ? t('system.setup.outcome.installedPaired')
        : t('system.setup.outcome.paired')
    case 'already-paired':
      return t('system.setup.outcome.alreadyPaired', { url: outcome.url })
    case 'installed-remote':
      return t('system.setup.outcome.installedRemote', { label: outcome.label })
    case 'cancelled':
      return t('system.setup.outcome.cancelled')
    case 'failed':
      return outcome.reason
  }
}

function ServerRow({
  api,
  location,
  pairedServer,
}: {
  api: SetupServerApi
  location: SetupLocationView
  pairedServer: string | null
}) {
  const t = useT()
  const [run, setRun] = useState<ServerRun>({ kind: 'idle' })
  const [log, setLog] = useState<readonly string[]>([])
  const [confirmOpen, setConfirmOpen] = useState(false)
  const container = usePortalContainer()
  const titleId = useId()
  const local = location.location === LOCAL_LOCATION
  const doneOutcome = run.kind === 'done' ? run.outcome : null
  const installed =
    location.server.installed ||
    (doneOutcome !== null && doneOutcome.kind !== 'failed' && doneOutcome.kind !== 'cancelled')
  const paired =
    pairedServer ??
    (doneOutcome?.kind === 'paired' || doneOutcome?.kind === 'already-paired'
      ? doneOutcome.url
      : null)
  const running = run.kind === 'running'

  async function start(pairOnly: boolean) {
    setConfirmOpen(false)
    setLog([])
    setRun({ kind: 'running', pairOnly })
    const stop = api.onServerInstallProgress((line) =>
      setLog((lines) => [...lines, line].slice(-LOG_LINES)),
    )
    try {
      const outcome = await api.installServer(location.location)
      setRun({ kind: 'done', outcome })
    } catch {
      setRun({
        kind: 'done',
        outcome: { kind: 'failed', reason: t('system.setup.serverInstallFailed') },
      })
    } finally {
      stop()
    }
  }

  const description = local
    ? t('system.setup.serverLocal')
    : t('system.setup.serverRemote', {
        location: locationDisplayLabel(location.location, location.label),
      })

  return (
    <div className="setup-tool-row" data-present={installed || undefined}>
      <div className="setup-tool-text">
        <div className="setup-tool-title">
          <span className="settings-row-label">Maru Server</span>
          <span className="setup-tool-badge" data-state={installed ? 'ok' : undefined}>
            {installed ? t('system.setup.installed') : t('system.mac.notInstalled')}
          </span>
          {location.server.version ? (
            <span className="setup-tool-badge">{displayVersion(location.server.version)}</span>
          ) : null}
        </div>
        <p className="settings-row-description">{description}</p>
        {local && paired && run.kind === 'idle' ? (
          <p className="runs-note">{t('system.setup.pairedWith', { url: paired })}</p>
        ) : null}
        {running ? (
          <p className="runs-note" role="status">
            {run.pairOnly ? t('system.connection.pairing') : t('system.setup.installingServer')}
          </p>
        ) : null}
        {log.length > 0 ? (
          <pre
            className="setup-tool-command setup-server-log"
            aria-label={t('system.setup.installerOutput')}
          >
            {log.join('\n')}
          </pre>
        ) : null}
        {doneOutcome ? (
          doneOutcome.kind === 'failed' ? (
            <p className="runs-error" role="alert">
              {outcomeText(doneOutcome)}
            </p>
          ) : (
            <p className="runs-note" role="status">
              {outcomeText(doneOutcome)}
            </p>
          )
        ) : null}
      </div>
      <div className="setup-tool-actions">
        {running ? (
          <button
            type="button"
            className="runs-button"
            onClick={() => void api.cancelServerInstall()}
          >
            {t('common.cancel')}
          </button>
        ) : null}
        {!running && !installed ? (
          <>
            <button
              type="button"
              className="runs-button runs-button-primary"
              onClick={() => setConfirmOpen(true)}
            >
              {t('system.setup.installServer')}
            </button>
            <Dialog.Root open={confirmOpen} onOpenChange={setConfirmOpen}>
              <Dialog.Portal container={container}>
                <Dialog.Overlay className="runs-dialog-overlay" />
                <Dialog.Content className="runs-dialog" aria-labelledby={titleId}>
                  <Dialog.Title className="runs-dialog-title" id={titleId}>
                    {t('system.setup.installServerTitle', {
                      location: locationDisplayLabel(location.location, location.label),
                    })}
                  </Dialog.Title>
                  <Dialog.Description className="runs-dialog-description">
                    {t('system.setup.installServerDescription', {
                      location: locationDisplayLabel(location.location, location.label),
                    })}
                  </Dialog.Description>
                  <pre className="setup-tool-command">{SERVER_INSTALL_COMMAND}</pre>
                  <p className="runs-dialog-description">
                    {local
                      ? t('system.setup.installNoteLocal')
                      : t('system.setup.installNoteRemote')}
                  </p>
                  <div className="runs-dialog-actions">
                    <Dialog.Close asChild>
                      <button type="button" className="runs-button">
                        {t('common.cancel')}
                      </button>
                    </Dialog.Close>
                    <button
                      type="button"
                      className="runs-button runs-button-primary"
                      onClick={() => void start(false)}
                    >
                      {t('system.setup.install')}
                    </button>
                  </div>
                </Dialog.Content>
              </Dialog.Portal>
            </Dialog.Root>
          </>
        ) : null}
        {!running && installed && local && !paired ? (
          <button
            type="button"
            className="runs-button runs-button-primary"
            onClick={() => void start(true)}
          >
            {t('system.setup.pairThisComputer')}
          </button>
        ) : null}
      </div>
    </div>
  )
}

function SemanticSearchLine() {
  const t = useT()
  const [down, setDown] = useState(false)
  useEffect(() => {
    let live = true
    void getVaultApi()
      .status()
      .then((result) => {
        if (live) setDown(result.ok && result.value.embeddings?.answering === false)
      })
    return () => {
      live = false
    }
  }, [])
  if (!down) return null
  return (
    <div className="settings-card">
      <div className="setup-tool-list">
        <div className="setup-tool-row">
          <div className="setup-tool-text">
            <p className="settings-row-description" role="status">
              {t('system.setup.semanticDown')}
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}

function LocationCard({
  location,
  homebrewInstallCommand,
  pairedServer,
  serverApi,
  onChanged,
}: {
  location: SetupLocationView
  homebrewInstallCommand: string
  pairedServer: string | null
  serverApi: SetupServerApi | null
  onChanged(): void
}) {
  return (
    <section aria-label={locationDisplayLabel(location.location, location.label)}>
      <h4 className="settings-group-title setup-location-title">
        {locationDisplayLabel(location.location, location.label)}
      </h4>
      <div className="settings-card">
        {location.probe.problem ? (
          <p className="runs-error setup-tool-problem" role="alert">
            {location.probe.problem}
          </p>
        ) : (
          <div className="setup-tool-list">
            {serverApi ? (
              <ServerRow api={serverApi} location={location} pairedServer={pairedServer} />
            ) : null}
            {location.rows.map((row) => (
              <ToolRow
                key={row.id}
                location={location}
                row={row}
                homebrewInstallCommand={homebrewInstallCommand}
                onChanged={onChanged}
              />
            ))}
            {backgroundNotices(location.probe).map((row) => (
              <div className="setup-tool-row" key={`background-${row.id}`}>
                <div className="setup-tool-text">
                  <p className="settings-row-description" role="status">
                    {row.state === 'installing'
                      ? t('system.setup.background.installing', { tool: row.id })
                      : t('system.setup.background.failed', {
                          tool: row.id,
                          reason: row.reason ?? '',
                        })}
                  </p>
                  {row.state === 'failed' && row.command ? (
                    <pre className="setup-tool-command">{row.command}</pre>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}

export function SetupCheckSettings() {
  const t = useT()
  const [serverApi] = useState(resolveServerApi)
  const [status, setStatus] = useState<Status>(() =>
    window.maru?.setup
      ? { kind: 'loading' }
      : { kind: 'failed', reason: t('system.setup.needsDesktop') },
  )

  const load = useCallback(async () => {
    if (!window.maru?.setup) {
      setStatus({ kind: 'failed', reason: t('system.setup.needsDesktop') })
      return
    }
    setStatus({ kind: 'loading' })
    try {
      const snapshot = await window.maru.setup.snapshot()
      setStatus({ kind: 'ready', snapshot })
    } catch {
      setStatus({ kind: 'failed', reason: t('system.setup.readFailed') })
    }
  }, [t])

  useEffect(() => {
    if (!window.maru?.setup) return
    let live = true
    void window.maru.setup.snapshot().then(
      (snapshot) => {
        if (live) setStatus({ kind: 'ready', snapshot })
      },
      () => {
        if (live) setStatus({ kind: 'failed', reason: t('system.setup.readFailed') })
      },
    )
    return () => {
      live = false
    }
  }, [t])

  async function dismiss() {
    if (!window.maru?.setup) return
    await window.maru.setup.dismiss()
    await load()
  }

  if (status.kind === 'loading')
    return <p className="settings-value">{t('system.setup.checking')}</p>
  if (status.kind === 'failed') {
    return (
      <p className="runs-error" role="alert">
        {status.reason}
      </p>
    )
  }

  const { snapshot } = status
  const missingRequired = snapshot.locations.some((location) =>
    location.rows.some((row) => row.level === 'required' && !row.present),
  )

  return (
    <div className="setup-check">
      <p className="settings-lede">{t('system.setup.lede')}</p>
      {snapshot.locations.map((location) => (
        <LocationCard
          key={location.location}
          location={location}
          homebrewInstallCommand={snapshot.homebrewInstallCommand}
          pairedServer={snapshot.pairedServer}
          serverApi={serverApi}
          onChanged={() => void load()}
        />
      ))}
      <SemanticSearchLine />
      {missingRequired && snapshot.openOnLaunch ? (
        <div className="setup-check-footer">
          <button type="button" className="runs-button" onClick={() => void dismiss()}>
            {t('system.setup.dontShow')}
          </button>
        </div>
      ) : null}
      <div className="setup-check-footer">
        {getStartedApi() ? (
          <button type="button" className="runs-button" onClick={() => void reopenGetStarted()}>
            {t('system.setup.showGetStarted')}
          </button>
        ) : null}
        <button type="button" className="runs-button" onClick={() => void load()}>
          {t('system.setup.recheck')}
        </button>
      </div>
    </div>
  )
}
