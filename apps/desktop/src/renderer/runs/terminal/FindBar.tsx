import { useEffect, useRef } from 'react'
import { useT } from '../../i18n'

interface FindBarProps {
  readonly query: string
  readonly status: string
  readonly onQueryChange: (query: string) => void
  readonly onNext: () => void
  readonly onPrevious: () => void
  readonly onClose: () => void
}

export function FindBar({
  query,
  status,
  onQueryChange,
  onNext,
  onPrevious,
  onClose,
}: FindBarProps) {
  const t = useT()
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [])

  return (
    <div className="runs-find" role="search" aria-label={t('runs.find.label')}>
      <input
        ref={inputRef}
        className="runs-find-input"
        type="search"
        value={query}
        placeholder={t('runs.find')}
        aria-label={t('runs.find.label')}
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        onChange={(event) => onQueryChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            onClose()
            return
          }
          if (event.key === 'Enter') {
            event.preventDefault()
            if (event.shiftKey) onPrevious()
            else onNext()
          }
        }}
      />
      <span className="runs-find-status" aria-live="polite">
        {status}
      </span>
      <button
        type="button"
        className="runs-button"
        aria-label={t('runs.find.previous')}
        onClick={onPrevious}
      >
        ↑
      </button>
      <button
        type="button"
        className="runs-button"
        aria-label={t('runs.find.next')}
        onClick={onNext}
      >
        ↓
      </button>
      <button
        type="button"
        className="runs-button"
        aria-label={t('runs.find.close')}
        onClick={onClose}
      >
        ×
      </button>
    </div>
  )
}
