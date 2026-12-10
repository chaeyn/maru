import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react'
import { MEMORY_TARGET, type MemoryApi, type MemoryFile } from '../../shared/memory'
import {
  editFactItem,
  isIsoDate,
  listActiveFactItems,
  listSupersededFactItems,
  restoreSupersededItem,
  retireFactItem,
  todayIsoDate,
  type ActiveFactItem,
  type SupersededFactItem,
} from '../../shared/memory-items'
import { formatBytes } from '../../shared/memory-prefs'
import { useT } from '../i18n'
import { appendMemoryHistory } from './memoryPrefs'
import { downloadText, MARKDOWN } from '../download'
import { ConfirmDelete, ItemEditor } from './MemoryFileDialogs'

type LoadedFacts = {
  factsFile: MemoryFile
  supersededFile: MemoryFile
}

type StatusNote = {
  text: string
  failed: boolean
}

type EditingItem = {
  index: number
  text: string
  date: string
  error: string | null
}

function fileSizeSummary(file: MemoryFile, notCreated: string): string {
  if (file.missing) return `${file.name} · ${notCreated}`
  return `${file.name} · ${formatBytes(file.size ?? file.content.length)}`
}

export function MemoryFactsPanel({
  api,
  agentId,
  canWrite,
  writeReason,
}: {
  api: MemoryApi
  agentId: string
  canWrite: boolean
  writeReason: string | null
}) {
  const t = useT()
  const [loaded, setLoaded] = useState<LoadedFacts | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<StatusNote | null>(null)
  const [busy, setBusy] = useState(false)
  const [editingItem, setEditingItem] = useState<EditingItem | null>(null)
  const [editingFile, setEditingFile] = useState<MemoryFile | null>(null)
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false)

  const reload = useCallback(async () => {
    const listed = await api.listByType(agentId, 'facts')
    if ('error' in listed) {
      setError(listed.error)
      setLoaded(null)
      return
    }
    const factsName =
      listed.items.find((item) => item.name === MEMORY_TARGET.facts)?.name ??
      listed.items[0]?.name ??
      MEMORY_TARGET.facts
    const [factsFile, supersededFile] = await Promise.all([
      api.read(agentId, factsName),
      api.read(agentId, MEMORY_TARGET.superseded),
    ])
    if ('error' in factsFile) {
      setError(factsFile.error)
      setLoaded(null)
      return
    }
    if ('error' in supersededFile) {
      setError(supersededFile.error)
      setLoaded(null)
      return
    }
    setError(null)
    setLoaded({ factsFile, supersededFile })
  }, [api, agentId])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const listed = await api.listByType(agentId, 'facts')
      if (cancelled) return
      if ('error' in listed) {
        setError(listed.error)
        setLoaded(null)
        return
      }
      const factsName =
        listed.items.find((item) => item.name === MEMORY_TARGET.facts)?.name ??
        listed.items[0]?.name ??
        MEMORY_TARGET.facts
      const [factsFile, supersededFile] = await Promise.all([
        api.read(agentId, factsName),
        api.read(agentId, MEMORY_TARGET.superseded),
      ])
      if (cancelled) return
      if ('error' in factsFile) {
        setError(factsFile.error)
        setLoaded(null)
        return
      }
      if ('error' in supersededFile) {
        setError(supersededFile.error)
        setLoaded(null)
        return
      }
      setError(null)
      setLoaded({ factsFile, supersededFile })
    })()
    return () => {
      cancelled = true
    }
  }, [api, agentId])

  const activeState = useMemo(
    () => (loaded ? listActiveFactItems(loaded.factsFile.content) : null),
    [loaded],
  )
  const supersededItems = useMemo(
    () =>
      loaded
        ? listSupersededFactItems(loaded.supersededFile.content, loaded.factsFile.content)
        : [],
    [loaded],
  )

  const openFileEditor = async (name: string) => {
    const file = await api.read(agentId, name)
    if ('error' in file) {
      setStatus({ text: file.error, failed: true })
      return
    }
    setEditingFile(file)
  }

  const startEditItem = (item: ActiveFactItem) => {
    setStatus(null)
    setEditingItem({
      index: item.index,
      text: item.text,
      date: item.date ?? '',
      error: null,
    })
  }

  const saveEditItem = async (event: FormEvent) => {
    event.preventDefault()
    if (!loaded || !editingItem || !canWrite || busy) return
    const trimmedText = editingItem.text.trim()
    if (trimmedText.length === 0) {
      setEditingItem({ ...editingItem, error: t('memory.items.emptyText') })
      return
    }
    const trimmedDate = editingItem.date.trim()
    if (trimmedDate.length > 0 && !isIsoDate(trimmedDate)) {
      setEditingItem({ ...editingItem, error: t('memory.items.invalidDate') })
      return
    }
    const nextContent = editFactItem(
      loaded.factsFile.content,
      editingItem.index,
      trimmedText,
      trimmedDate || null,
    )
    if (nextContent === null) {
      setEditingItem({ ...editingItem, error: t('memory.items.emptyText') })
      return
    }
    if (nextContent === loaded.factsFile.content) {
      setEditingItem(null)
      return
    }
    setBusy(true)
    setStatus(null)
    const previous = loaded.factsFile
    const result = await api.save({
      agentId,
      name: previous.name,
      content: nextContent,
      expectedHash: previous.missing ? null : previous.hash,
    })
    setBusy(false)
    if (result.ok) {
      appendMemoryHistory({
        id: `hist-${Date.now()}`,
        at: Date.now(),
        agentId,
        name: previous.name,
        type: 'facts',
        action: 'save',
        source: 'user',
        previousContent: previous.content,
        previousHash: previous.hash,
      })
      setLoaded((current) => (current ? { ...current, factsFile: result.file } : current))
      setEditingItem(null)
      setStatus({ text: t('memory.saved'), failed: false })
      return
    }
    if (result.code === 'conflict') {
      setEditingItem(null)
      await reload()
      setStatus({ text: t('memory.conflictReloaded'), failed: true })
      return
    }
    setStatus({ text: t('memory.notSaved', { reason: result.reason }), failed: true })
  }

  const retireItem = async (item: ActiveFactItem) => {
    if (!loaded || !canWrite || busy) return
    const plan = retireFactItem(
      loaded.factsFile.content,
      loaded.supersededFile.content,
      item.index,
      todayIsoDate(),
    )
    if (plan === null) return
    setBusy(true)
    setStatus(null)
    const previousFacts = loaded.factsFile
    const previousSuperseded = loaded.supersededFile
    const factsResult = await api.save({
      agentId,
      name: previousFacts.name,
      content: plan.facts,
      expectedHash: previousFacts.missing ? null : previousFacts.hash,
    })
    if (!factsResult.ok) {
      setBusy(false)
      if (factsResult.code === 'conflict') {
        setEditingItem(null)
        await reload()
        setStatus({ text: t('memory.conflictReloaded'), failed: true })
        return
      }
      setStatus({ text: t('memory.notSaved', { reason: factsResult.reason }), failed: true })
      return
    }
    const supersededResult = await api.save({
      agentId,
      name: MEMORY_TARGET.superseded,
      content: plan.superseded,
      expectedHash: previousSuperseded.missing ? null : previousSuperseded.hash,
    })
    if (!supersededResult.ok) {
      await api.save({
        agentId,
        name: previousFacts.name,
        content: previousFacts.content,
        expectedHash: factsResult.file.hash,
      })
      setBusy(false)
      setEditingItem(null)
      await reload()
      if (supersededResult.code === 'conflict') {
        setStatus({ text: t('memory.conflictReloaded'), failed: true })
        return
      }
      setStatus({ text: t('memory.notSaved', { reason: supersededResult.reason }), failed: true })
      return
    }
    appendMemoryHistory({
      id: `hist-${Date.now()}`,
      at: Date.now(),
      agentId,
      name: previousFacts.name,
      type: 'facts',
      action: 'save',
      source: 'user',
      previousContent: previousFacts.content,
      previousHash: previousFacts.hash,
    })
    setLoaded({ factsFile: factsResult.file, supersededFile: supersededResult.file })
    if (editingItem?.index === item.index) setEditingItem(null)
    setBusy(false)
    setStatus({ text: t('memory.items.retired'), failed: false })
  }

  const restoreItem = async (item: SupersededFactItem) => {
    if (!loaded || !canWrite || busy) return
    const plan = restoreSupersededItem(
      loaded.factsFile.content,
      loaded.supersededFile.content,
      item,
    )
    if (plan === null) return
    setBusy(true)
    setStatus(null)
    const previousFacts = loaded.factsFile
    const previousSuperseded = loaded.supersededFile
    if (plan.changedSuperseded) {
      const supersededResult = await api.save({
        agentId,
        name: MEMORY_TARGET.superseded,
        content: plan.superseded,
        expectedHash: previousSuperseded.missing ? null : previousSuperseded.hash,
      })
      if (!supersededResult.ok) {
        setBusy(false)
        if (supersededResult.code === 'conflict') {
          await reload()
          setStatus({ text: t('memory.conflictReloaded'), failed: true })
          return
        }
        setStatus({ text: t('memory.notSaved', { reason: supersededResult.reason }), failed: true })
        return
      }
      if (!plan.changedFacts) {
        setLoaded({ factsFile: previousFacts, supersededFile: supersededResult.file })
        setBusy(false)
        setStatus({ text: t('memory.items.restored'), failed: false })
        return
      }
      const factsResult = await api.save({
        agentId,
        name: previousFacts.name,
        content: plan.facts,
        expectedHash: previousFacts.missing ? null : previousFacts.hash,
      })
      if (!factsResult.ok) {
        await api.save({
          agentId,
          name: MEMORY_TARGET.superseded,
          content: previousSuperseded.content,
          expectedHash: supersededResult.file.hash,
        })
        setBusy(false)
        await reload()
        if (factsResult.code === 'conflict') {
          setStatus({ text: t('memory.conflictReloaded'), failed: true })
          return
        }
        setStatus({ text: t('memory.notSaved', { reason: factsResult.reason }), failed: true })
        return
      }
      appendMemoryHistory({
        id: `hist-${Date.now()}`,
        at: Date.now(),
        agentId,
        name: previousFacts.name,
        type: 'facts',
        action: 'save',
        source: 'user',
        previousContent: previousFacts.content,
        previousHash: previousFacts.hash,
      })
      setLoaded({ factsFile: factsResult.file, supersededFile: supersededResult.file })
      setBusy(false)
      setStatus({ text: t('memory.items.restored'), failed: false })
      return
    }
    const factsResult = await api.save({
      agentId,
      name: previousFacts.name,
      content: plan.facts,
      expectedHash: previousFacts.missing ? null : previousFacts.hash,
    })
    setBusy(false)
    if (!factsResult.ok) {
      if (factsResult.code === 'conflict') {
        await reload()
        setStatus({ text: t('memory.conflictReloaded'), failed: true })
        return
      }
      setStatus({ text: t('memory.notSaved', { reason: factsResult.reason }), failed: true })
      return
    }
    appendMemoryHistory({
      id: `hist-${Date.now()}`,
      at: Date.now(),
      agentId,
      name: previousFacts.name,
      type: 'facts',
      action: 'save',
      source: 'user',
      previousContent: previousFacts.content,
      previousHash: previousFacts.hash,
    })
    setLoaded({ factsFile: factsResult.file, supersededFile: previousSuperseded })
    setStatus({ text: t('memory.items.restored'), failed: false })
  }

  const exportFacts = () => {
    if (!loaded || loaded.factsFile.missing) return
    downloadText(
      `${agentId}-facts.md`,
      `# ${loaded.factsFile.name}\n\n${loaded.factsFile.content}\n`,
      MARKDOWN,
    )
    setStatus({ text: t('memory.exported'), failed: false })
  }

  const clearAllFacts = async () => {
    if (!loaded || !canWrite) return
    setConfirmDeleteAll(false)
    setBusy(true)
    setStatus({ text: t('memory.clearing'), failed: false })
    const result = await api.deleteType({ agentId, type: 'facts' })
    setBusy(false)
    if (!result.ok) {
      setStatus({ text: result.reason, failed: true })
      return
    }
    appendMemoryHistory({
      id: `hist-${Date.now()}`,
      at: Date.now(),
      agentId,
      name: '*:facts',
      type: 'facts',
      action: 'clear',
      source: 'user',
    })
    setEditingItem(null)
    await reload()
    setStatus({ text: t('memory.clearedFiles', { count: result.cleared.length }), failed: false })
  }

  const cancelEditOnEscape = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Escape') return
    event.stopPropagation()
    setEditingItem(null)
  }

  const factsLabel = t('memory.tab.facts')
  const factsPresent = Boolean(loaded && !loaded.factsFile.missing)
  const supersededPresent = Boolean(loaded && !loaded.supersededFile.missing)

  return (
    <div className="memory-settings-panel">
      <section
        className="settings-group memory-facts-group"
        aria-label={t('memory.filesOf', { label: factsLabel })}
      >
        <h4 className="settings-group-title">{factsLabel}</h4>
        <div className="settings-card">
          <div className="settings-row memory-settings-summary">
            <div className="settings-row-text">
              <span className="settings-row-label">
                {activeState
                  ? t('memory.itemCount', { count: activeState.items.length })
                  : t('common.loading')}
              </span>
              <span className="settings-row-description">
                {loaded ? fileSizeSummary(loaded.factsFile, t('memory.notCreated')) : '—'}
              </span>
            </div>
            <div className="settings-row-actions">
              <button
                type="button"
                className="text-button"
                disabled={busy}
                onClick={() => void reload()}
              >
                {t('common.refresh')}
              </button>
              <button
                type="button"
                className="text-button"
                disabled={!loaded || busy}
                onClick={() => loaded && void openFileEditor(loaded.factsFile.name)}
              >
                {canWrite ? t('memory.editFile') : t('memory.viewFile')}
              </button>
              <button
                type="button"
                className="text-button"
                disabled={!factsPresent || busy}
                onClick={exportFacts}
              >
                {t('memory.export')}
              </button>
              {canWrite && (
                <button
                  type="button"
                  className="text-button"
                  data-variant="danger"
                  disabled={!factsPresent || busy}
                  onClick={() => setConfirmDeleteAll(true)}
                >
                  {t('memory.deleteAll')}
                </button>
              )}
            </div>
          </div>
          {!canWrite && writeReason && <p className="settings-card-note">{writeReason}</p>}
          {activeState && activeState.notLoadedCount > 0 && (
            <p className="settings-card-note">
              {t('memory.items.overBudgetNote', { count: activeState.notLoadedCount })}
            </p>
          )}
          {error && (
            <p className="settings-card-note" role="alert">
              {error}
            </p>
          )}
          {status && (
            <p
              className="settings-card-note"
              data-tone={status.failed ? 'danger' : undefined}
              role={status.failed ? 'alert' : 'status'}
            >
              {status.text}
            </p>
          )}
          {activeState && (
            <ul className="memory-settings-list memory-items-list">
              {activeState.items.map((item) => {
                const isEditing = editingItem?.index === item.index
                return (
                  <li
                    key={`${item.firstLine}:${item.index}`}
                    className="settings-row memory-settings-item memory-fact-item"
                    data-loaded={item.fits ? 'true' : 'false'}
                  >
                    {isEditing ? (
                      <form
                        className="memory-item-edit-form"
                        onSubmit={(event) => void saveEditItem(event)}
                      >
                        <textarea
                          className="text-input memory-item-edit-text"
                          rows={2}
                          aria-label={t('memory.items.editTextLabel')}
                          onKeyDown={cancelEditOnEscape}
                          aria-invalid={
                            editingItem.error === t('memory.items.emptyText') || undefined
                          }
                          value={editingItem.text}
                          onChange={(event) =>
                            setEditingItem({
                              ...editingItem,
                              text: event.target.value,
                              error: null,
                            })
                          }
                        />
                        <div className="memory-item-edit-controls">
                          <input
                            type="text"
                            className="text-input memory-item-edit-date"
                            aria-label={t('memory.items.editDateLabel')}
                            onKeyDown={cancelEditOnEscape}
                            aria-invalid={
                              editingItem.error === t('memory.items.invalidDate') || undefined
                            }
                            placeholder={t('memory.items.editDatePlaceholder')}
                            value={editingItem.date}
                            onChange={(event) =>
                              setEditingItem({
                                ...editingItem,
                                date: event.target.value,
                                error: null,
                              })
                            }
                            autoComplete="off"
                            spellCheck={false}
                          />
                          <div className="settings-row-actions">
                            <button
                              type="button"
                              className="text-button"
                              disabled={busy}
                              onClick={() => setEditingItem(null)}
                            >
                              {t('common.cancel')}
                            </button>
                            <button
                              type="submit"
                              className="text-button"
                              data-variant="primary"
                              disabled={busy || editingItem.text.trim().length === 0}
                            >
                              {t('common.save')}
                            </button>
                          </div>
                        </div>
                        {editingItem.error && (
                          <p className="memory-item-edit-error" role="alert">
                            {editingItem.error}
                          </p>
                        )}
                      </form>
                    ) : (
                      <>
                        <div className="settings-row-text">
                          <span className="settings-row-label memory-item-text">{item.text}</span>
                          {(item.date !== null || !item.fits) && (
                            <span className="settings-row-description memory-item-meta">
                              {item.date !== null && (
                                <span>{t('memory.items.asOf', { date: item.date })}</span>
                              )}
                              {!item.fits && (
                                <span className="memory-item-badge">
                                  {t('memory.items.notLoaded')}
                                </span>
                              )}
                            </span>
                          )}
                        </div>
                        {canWrite && (
                          <div className="settings-row-actions">
                            <button
                              type="button"
                              className="text-button"
                              disabled={busy}
                              onClick={() => startEditItem(item)}
                            >
                              {t('common.edit')}
                            </button>
                            <button
                              type="button"
                              className="text-button"
                              disabled={busy}
                              onClick={() => void retireItem(item)}
                            >
                              {t('memory.items.retire')}
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </li>
                )
              })}
              {activeState.items.length === 0 && (
                <li className="settings-row memory-settings-empty">{t('memory.items.empty')}</li>
              )}
            </ul>
          )}
        </div>
      </section>

      <section
        className="settings-group memory-superseded-group"
        aria-label={t('memory.superseded.title')}
      >
        <h4 className="settings-group-title">{t('memory.superseded.title')}</h4>
        <div className="settings-card">
          <div className="settings-row memory-settings-summary">
            <div className="settings-row-text">
              <span className="settings-row-label">
                {loaded
                  ? t('memory.itemCount', { count: supersededItems.length })
                  : t('common.loading')}
              </span>
              <span className="settings-row-description">
                {loaded ? fileSizeSummary(loaded.supersededFile, t('memory.notCreated')) : '—'}
              </span>
            </div>
            <div className="settings-row-actions">
              <button
                type="button"
                className="text-button"
                disabled={!supersededPresent || busy}
                onClick={() => loaded && void openFileEditor(loaded.supersededFile.name)}
              >
                {t('memory.viewFile')}
              </button>
            </div>
          </div>
          {loaded && (
            <ul className="memory-settings-list memory-superseded-list">
              {supersededItems.map((item) => {
                const dateParts: string[] = []
                if (item.asOf !== null) dateParts.push(t('memory.items.asOf', { date: item.asOf }))
                if (item.supersededDate !== null) {
                  dateParts.push(t('memory.superseded.date', { date: item.supersededDate }))
                } else {
                  dateParts.push(t('memory.superseded.marked'))
                }
                return (
                  <li
                    key={`${item.source}:${item.firstLine}:${item.index}`}
                    className="settings-row memory-settings-item memory-superseded-item"
                  >
                    <div className="settings-row-text">
                      <span className="settings-row-label memory-item-text memory-item-superseded-text">
                        {item.text}
                      </span>
                      <span className="settings-row-description memory-item-meta">
                        {dateParts.join(' · ')}
                      </span>
                      {item.replacedBy !== null && (
                        <span className="settings-row-description memory-item-replaced">
                          {t('memory.superseded.replacedBy', { text: item.replacedBy })}
                        </span>
                      )}
                    </div>
                    {canWrite && (
                      <div className="settings-row-actions">
                        <button
                          type="button"
                          className="text-button"
                          disabled={busy}
                          onClick={() => void restoreItem(item)}
                        >
                          {t('memory.superseded.restore')}
                        </button>
                      </div>
                    )}
                  </li>
                )
              })}
              {supersededItems.length === 0 && (
                <li className="settings-row memory-settings-empty">
                  {t('memory.superseded.empty')}
                </li>
              )}
            </ul>
          )}
        </div>
      </section>

      {editingFile && (
        <ItemEditor
          api={api}
          agentId={agentId}
          file={editingFile}
          canWrite={canWrite}
          onClose={() => setEditingFile(null)}
          onSaved={(file) => {
            setEditingFile(file)
            void reload()
          }}
        />
      )}
      {confirmDeleteAll && (
        <ConfirmDelete
          title={t('memory.confirm.deleteAll', { label: factsLabel })}
          confirmWord={factsLabel}
          busy={busy}
          onCancel={() => setConfirmDeleteAll(false)}
          onConfirm={() => void clearAllFacts()}
        />
      )}
    </div>
  )
}
