// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bindFeedbackNav } from './settingsNav'
import { UpdateSettings } from './UpdateSettings'

afterEach(cleanup)

describe('UpdateSettings feedback row', () => {
  it('offers Send feedback even when the updater is unavailable', () => {
    const opened = vi.fn()
    const unbind = bindFeedbackNav(opened)
    render(<UpdateSettings />)
    expect(screen.getByText('Unavailable in the browser preview')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Send feedback' }))
    unbind()
    expect(opened).toHaveBeenCalledTimes(1)
  })
})
