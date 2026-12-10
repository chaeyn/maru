/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ShortcutsDialog, WhatsNewDialog } from './HelpDialogs'

afterEach(cleanup)

describe('ShortcutsDialog', () => {
  it('lists the app and tab shortcuts for the platform', () => {
    render(<ShortcutsDialog platform="darwin" onClose={() => undefined} />)
    expect(screen.getByRole('dialog').textContent).toContain('Command palette')
    expect(screen.getByText('⌘K')).toBeTruthy()
    expect(screen.getByText('⌘T')).toBeTruthy()
  })

  it('uses Ctrl chords off macOS and closes', () => {
    const onClose = vi.fn()
    render(<ShortcutsDialog platform="linux" onClose={onClose} />)
    expect(screen.getByText('Ctrl+K')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalled()
  })
})

describe('WhatsNewDialog', () => {
  it('shows the release notes with the version and can be dismissed', () => {
    const onClose = vi.fn()
    render(<WhatsNewDialog version="0.2.0" notes="Faster start." onClose={onClose} />)
    expect(screen.getByRole('dialog').textContent).toContain('Faster start.')
    expect(screen.getByText('Maru 0.2.0')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalled()
  })

  it('says so when a version has no notes', () => {
    render(<WhatsNewDialog version="" notes="" onClose={() => undefined} />)
    expect(screen.getByRole('dialog').textContent).toContain('no release notes')
  })
})
