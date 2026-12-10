import * as RadioGroup from '@radix-ui/react-radio-group'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { MemoryApi, MemoryFile, MemoryType, MemoryTypeList } from '../../shared/memory'
import {
  MEMORY_TYPE_TABS,
  formatBytes,
  formatUpdatedAt,
  isEpisodicRetention,
  type EpisodicRetention,
  type MemoryHistoryEntry,
  type MemorySettingsTab,
} from '../../shared/memory-prefs'
import { useT } from '../i18n'
import { useAssistant, useAssistantState } from './context'
import {
  appendMemoryHistory,
  loadMemoryHistory,
  loadMemoryPrefs,
  removeMemoryHistoryEntry,
  setEpisodicRetention,
} from './memoryPrefs'
import { runOptimisticMutation } from './optimisticMutation'
import { ChoiceMenu } from './ChatControls'
import { MemoryFactsPanel } from './MemoryFactsPanel'
import { downloadText, MARKDOWN } from '../download'
import { ConfirmDelete, ItemEditor } from './MemoryFileDialogs'
import { historyLabel, itemDetail, pickMemoryAgent } from './memorySettingsText'
import { selectCurrentAgent } from './store'
import { Group, Row } from './ui'

const TYPE_TABS = MEMORY_TYPE_TABS.filter((tab) => tab.id !== 'history')

function TypePanel({
  api,
  agentId,
  type,
  canWrite,
  writeReason,
}: {
  api: MemoryApi
  agentId: string
  type: MemoryType
  canWrite: boolean
  writeReason: string | null
}) {
  const t = useT()
  const [listed, setListed] = useState<MemoryTypeList | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<MemoryFile | null>(null)
  const [confirm, setConfirm] = useState<'item' | 'all' | null>(null)
  const [pendingName, setPendingName] = useState<string | null>(null)
  const [busy] = useState(false)
  const [status, setStatus] = useState<string | null>(null)
  const prefs = loadMemoryPrefs(agentId)
  const presentCount = listed?.items.filter((item) => !item.missing).length ?? 0

  const reload = useCallback(async () => {
    const result = await api.listByType(agentId, type)
    if ('error' in result) {
      setError(result.error)
      setListed(null)
      return
    }
    setError(null)
    setListed(result)
  }, [api, agentId, type])

  useEffect(() => {
    let cancelled = false
    void api.listByType(agentId, type).then((result) => {
      if (cancelled) return
      if ('error' in result) {
        setError(result.error)
        setListed(null)
        return
      }
      setError(null)
      setListed(result)
    })
    return () => {
      cancelled = true
    }
  }, [api, agentId, type])

  const openItem = async (name: string) => {
    const file = await api.read(agentId, name)
    if ('error' in file) {
      setStatus(file.error)
      return
    }
    setEditing(file)
  }

  const exportAll = async () => {
    if (!listed || presentCount === 0) return
    const chunks: string[] = []
    for (const item of listed.items) {
      if (item.missing) continue
      const file = await api.read(agentId, item.name)
      if ('error' in file) continue
      chunks.push(`# ${item.name}\n\n${file.content}\n`)
    }
    downloadText(`${agentId}-${type}.md`, chunks.join('\n---\n\n'), MARKDOWN)
    setStatus(t('memory.exported'))
  }

  const clearItem = async (name: string) => {
    const current = await api.read(agentId, name)
    if ('error' in current) {
      setStatus(current.error)
      return
    }
    const previous = listed
    setConfirm(null)
    setPendingName(null)
    setStatus(t('memory.clearingName', { name }))
    if (listed) {
      setListed({
        ...listed,
        items: listed.items.filter((item) => item.name !== name),
        totalBytes: Math.max(
          0,
          listed.totalBytes - (listed.items.find((item) => item.name === name)?.size ?? 0),
        ),
      })
    }
    const ok = await runOptimisticMutation({
      failureLabel: t('memory.clearFailed', { name }),
      apply() {
        return previous
      },
      rollback(snapshot) {
        setListed(snapshot)
      },
      commit: async () => {
        const result = await api.deleteItem({
          agentId,
          name,
          expectedHash: current.hash,
        })
        if (!result.ok) {
          return {
            ok: false as const,
            error: result.code === 'unsupported' ? result.reason : result.code,
          }
        }
        return { ok: true as const }
      },
    })
    if (!ok) {
      setStatus(null)
      return
    }
    appendMemoryHistory({
      id: `hist-${Date.now()}`,
      at: Date.now(),
      agentId,
      name,
      type,
      action: 'clear',
      source: 'user',
      previousContent: current.content,
      previousHash: current.hash,
    })
    setStatus(t('memory.clearedName', { name }))
  }

  const clearAll = () => {
    const previous = listed
    setConfirm(null)
    setStatus(t('memory.clearing'))
    if (listed) setListed({ ...listed, items: [], totalBytes: 0 })
    void runOptimisticMutation({
      failureLabel: t('memory.clearFailed', { name: type }),
      apply() {
        return previous
      },
      rollback(snapshot) {
        setListed(snapshot)
      },
      commit: async () => {
        const result = await api.deleteType({ agentId, type })
        if (!result.ok) {
          return {
            ok: false as const,
            error: result.code === 'unsupported' ? result.reason : result.reason,
          }
        }
        appendMemoryHistory({
          id: `hist-${Date.now()}`,
          at: Date.now(),
          agentId,
          name: `*:${type}`,
          type,
          action: 'clear',
          source: 'user',
        })
        setStatus(t('memory.clearedFiles', { count: result.cleared.length }))
        return { ok: true as const }
      },
    }).then((ok) => {
      if (!ok) setStatus(null)
    })
  }

  const onRetention = (value: string) => {
    if (!isEpisodicRetention(value)) return
    setEpisodicRetention(agentId, value)
    setStatus(
      value === 'never'
        ? t('memory.retentionSetNever')
        : t('memory.retentionSetDays', { days: value }),
    )
  }

  const tabMeta = TYPE_TABS.find((tab) => tab.id === type)
  const label = tabMeta ? t(tabMeta.label) : type

  return (
    <div className="memory-settings-panel">
      {type === 'episodic' && (
        <Group title={t('memory.retention')}>
          <Row label={t('memory.episodicRetention')} description={t('memory.retentionHint')}>
            <RadioGroup.Root
              className="segmented"
              value={prefs.episodicRetention}
              onValueChange={onRetention}
              aria-label={t('memory.episodicRetention')}
              orientation="horizontal"
            >
              {(['never', '30', '90'] as EpisodicRetention[]).map((value) => (
                <RadioGroup.Item key={value} value={value} className="segment">
                  {value === 'never'
                    ? t('memory.retentionNever')
                    : t('memory.retentionDays', { count: Number(value) })}
                </RadioGroup.Item>
              ))}
            </RadioGroup.Root>
          </Row>
        </Group>
      )}

      {(type === 'artifacts-logs' || type === 'artifacts-cache') && (
        <Group title={t('memory.cleanupThresholds')}>
          <p className="settings-card-note memory-settings-thresholds">
            {t('memory.thresholdsNote', {
              cacheDays: prefs.cleanup.cacheUnusedDays,
              cacheMax: formatBytes(prefs.cleanup.cacheMaxBytes),
              logsDays: prefs.cleanup.logsKeepDays,
              logsMax: formatBytes(prefs.cleanup.logsMaxBytes),
            })}
          </p>
        </Group>
      )}

      <section className="settings-group" aria-label={t('memory.filesOf', { label })}>
        <h4 className="settings-group-title">{label}</h4>
        <div className="settings-card">
          <div className="settings-row memory-settings-summary">
            <div className="settings-row-text">
              <span className="settings-row-label">
                {listed ? t('memory.itemCount', { count: presentCount }) : t('common.loading')}
              </span>
              <span className="settings-row-description">
                {listed ? formatBytes(listed.totalBytes) : '—'}
              </span>
            </div>
            <div className="settings-row-actions">
              <button type="button" className="text-button" onClick={() => void reload()}>
                {t('common.refresh')}
              </button>
              <button
                type="button"
                className="text-button"
                disabled={presentCount === 0}
                onClick={() => void exportAll()}
              >
                {t('memory.export')}
              </button>
              {canWrite && (
                <button
                  type="button"
                  className="text-button"
                  data-variant="danger"
                  disabled={presentCount === 0}
                  onClick={() => setConfirm('all')}
                >
                  {t('memory.deleteAll')}
                </button>
              )}
            </div>
          </div>
          {!canWrite && writeReason && <p className="settings-card-note">{writeReason}</p>}
          {type === 'profile' && <p className="settings-card-note">{t('memory.sharedProfile')}</p>}
          {error && (
            <p className="settings-card-note" role="alert">
              {error}
            </p>
          )}
          {status && (
            <p className="settings-card-note" role="status">
              {status}
            </p>
          )}
          {listed && (
            <ul className="memory-settings-list">
              {listed.items.map((item) => (
                <li key={item.name} className="settings-row memory-settings-item">
                  <div className="settings-row-text">
                    <span className="settings-row-label memory-settings-name">{item.name}</span>
                    <span className="settings-row-description">{itemDetail(item)}</span>
                  </div>
                  <div className="settings-row-actions">
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => void openItem(item.name)}
                    >
                      {t('memory.view')}
                    </button>
                    {canWrite && !item.missing && (
                      <button
                        type="button"
                        className="text-button"
                        data-variant="danger"
                        onClick={() => {
                          setPendingName(item.name)
                          setConfirm('item')
                        }}
                      >
                        {t('common.delete')}
                      </button>
                    )}
                  </div>
                </li>
              ))}
              {listed.items.length === 0 && (
                <li className="settings-row memory-settings-empty">
                  {listed.gap ? t('memory.cannotList') : t('memory.noFiles')}
                </li>
              )}
            </ul>
          )}
        </div>
      </section>

      {editing && (
        <ItemEditor
          api={api}
          agentId={agentId}
          file={editing}
          canWrite={canWrite}
          onClose={() => setEditing(null)}
          onSaved={(file) => {
            setEditing(file)
            void reload()
          }}
        />
      )}
      {confirm === 'item' && pendingName && (
        <ConfirmDelete
          title={t('memory.confirm.deleteFile')}
          path={pendingName}
          confirmWord={pendingName.split('/').pop() ?? pendingName}
          extraCodeAck={type === 'artifacts-code'}
          busy={busy}
          onCancel={() => {
            setConfirm(null)
            setPendingName(null)
          }}
          onConfirm={() => void clearItem(pendingName)}
        />
      )}
      {confirm === 'all' && (
        <ConfirmDelete
          title={t('memory.confirm.deleteAll', { label })}
          confirmWord={label}
          extraCodeAck={type === 'artifacts-code'}
          busy={busy}
          onCancel={() => setConfirm(null)}
          onConfirm={() => void clearAll()}
        />
      )}
    </div>
  )
}

function HistoryPanel({
  api,
  agentId,
  canWrite,
}: {
  api: MemoryApi
  agentId: string
  canWrite: boolean
}) {
  const t = useT()
  const [entries, setEntries] = useState(() => loadMemoryHistory(agentId))
  const [status, setStatus] = useState<string | null>(null)

  const refreshHistory = () => setEntries(loadMemoryHistory(agentId))

  const undo = async (entry: MemoryHistoryEntry) => {
    if (!canWrite || entry.previousContent === undefined) {
      setStatus(t('memory.nothingToUndo'))
      return
    }
    const current = await api.read(agentId, entry.name)
    if ('error' in current) {
      setStatus(current.error)
      return
    }
    const result = await api.save({
      agentId,
      name: entry.name,
      content: entry.previousContent,
      expectedHash: current.missing ? null : current.hash,
    })
    if (!result.ok) {
      setStatus(result.code === 'conflict' ? t('memory.undoConflict') : result.reason)
      return
    }
    appendMemoryHistory({
      id: `hist-${Date.now()}`,
      at: Date.now(),
      agentId,
      name: entry.name,
      type: entry.type,
      action: 'undo',
      source: 'user',
      previousContent: current.content,
      previousHash: current.hash,
    })
    removeMemoryHistoryEntry(agentId, entry.id)
    refreshHistory()
    setStatus(t('memory.restored', { name: entry.name }))
  }

  return (
    <div className="memory-settings-panel">
      <section className="settings-group" aria-label={t('memory.tab.history')}>
        <h4 className="settings-group-title">{t('memory.tab.history')}</h4>
        <p className="settings-lede">{t('memory.historyLede')}</p>
        <div className="settings-card">
          {status && (
            <p className="settings-card-note memory-settings-status" role="status">
              {status}
            </p>
          )}
          <ul className="memory-settings-list">
            {entries.map((entry) => (
              <li key={entry.id} className="settings-row memory-settings-item">
                <div className="settings-row-text">
                  <span className="settings-row-label memory-settings-name">
                    {historyLabel(entry)}
                  </span>
                  <span className="settings-row-description">{formatUpdatedAt(entry.at)}</span>
                </div>
                {canWrite &&
                  entry.previousContent !== undefined &&
                  entry.name !== `*:${entry.type}` && (
                    <div className="settings-row-actions">
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => void undo(entry)}
                      >
                        {t('memory.undo')}
                      </button>
                    </div>
                  )}
              </li>
            ))}
            {entries.length === 0 && (
              <li className="settings-row memory-settings-empty">{t('memory.noHistory')}</li>
            )}
          </ul>
        </div>
      </section>
    </div>
  )
}

export function MemorySettings({ initialAgentId }: { initialAgentId?: string | undefined } = {}) {
  const t = useT()
  const { memory } = useAssistant()
  const state = useAssistantState()
  const agents = state.index.agents
  const currentAgentId = selectCurrentAgent(state)?.id
  const [agentId, setAgentId] = useState(initialAgentId ?? '')
  const [tab, setTab] = useState<MemorySettingsTab>('profile')
  const [writeReason, setWriteReason] = useState<string | null>(null)
  const [canWrite, setCanWrite] = useState(false)

  const selectedAgentId = pickMemoryAgent(
    agents.map((agent) => agent.id),
    agentId,
    currentAgentId,
  )

  useEffect(() => {
    if (!memory || !selectedAgentId) return
    let cancelled = false
    void memory.load(selectedAgentId).then((snapshot) => {
      if (cancelled) return
      if ('error' in snapshot) {
        setCanWrite(false)
        setWriteReason(snapshot.error)
        return
      }
      setCanWrite(snapshot.access.canWrite)
      setWriteReason(snapshot.access.canWrite ? null : snapshot.access.reason)
    })
    return () => {
      cancelled = true
    }
  }, [memory, selectedAgentId])

  const agentOptions = useMemo(
    () => agents.map((agent) => ({ id: agent.id, label: agent.name })),
    [agents],
  )

  if (!memory) {
    return <p className="settings-row-description">{t('memory.needsServer')}</p>
  }

  if (agents.length === 0 || !selectedAgentId) {
    return <p className="settings-row-description">{t('memory.noBots')}</p>
  }

  const tabLabel = MEMORY_TYPE_TABS.find((candidate) => candidate.id === tab)?.label

  return (
    <section className="memory-settings" aria-label={t('memory.title')}>
      <Group title={t('memory.show')}>
        <Row label={t('memory.bot')} description={t('memory.botHint')}>
          <ChoiceMenu
            name={t('memory.bot')}
            text={
              agentOptions.find((agent) => agent.id === selectedAgentId)?.label ??
              t('memory.pickBot')
            }
            availability={{ ok: true }}
            items={agentOptions}
            value={selectedAgentId}
            align="end"
            side="bottom"
            onSelect={setAgentId}
          />
        </Row>
        <Row label={t('memory.type')} description={t('memory.typeHint')}>
          <ChoiceMenu
            name={t('memory.memoryType')}
            text={tabLabel ? t(tabLabel) : tab}
            availability={{ ok: true }}
            items={MEMORY_TYPE_TABS.map((candidate) => ({
              id: candidate.id,
              label: t(candidate.label),
            }))}
            value={tab}
            align="end"
            side="bottom"
            onSelect={(id) => {
              const next = MEMORY_TYPE_TABS.find((candidate) => candidate.id === id)
              if (next) setTab(next.id)
            }}
          />
        </Row>
      </Group>

      {tab === 'history' ? (
        <HistoryPanel
          key={selectedAgentId}
          api={memory}
          agentId={selectedAgentId}
          canWrite={canWrite}
        />
      ) : tab === 'facts' ? (
        <MemoryFactsPanel
          key={selectedAgentId}
          api={memory}
          agentId={selectedAgentId}
          canWrite={canWrite}
          writeReason={writeReason}
        />
      ) : (
        <TypePanel
          api={memory}
          agentId={selectedAgentId}
          type={tab}
          canWrite={canWrite}
          writeReason={writeReason}
        />
      )}
    </section>
  )
}
