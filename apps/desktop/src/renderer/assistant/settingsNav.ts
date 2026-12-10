import type { SettingsSection } from './Sidebar'

type Listener = (section: SettingsSection) => void

let listener: Listener | null = null

export function bindSettingsNav(next: Listener): () => void {
  listener = next
  return () => {
    if (listener === next) listener = null
  }
}

export function requestOpenSettings(section: SettingsSection): void {
  listener?.(section)
}

let newBotListener: (() => void) | null = null

export function bindNewBotNav(next: () => void): () => void {
  newBotListener = next
  return () => {
    if (newBotListener === next) newBotListener = null
  }
}

export function requestNewBot(): boolean {
  if (!newBotListener) return false
  newBotListener()
  return true
}

let feedbackListener: (() => void) | null = null

export function bindFeedbackNav(next: () => void): () => void {
  feedbackListener = next
  return () => {
    if (feedbackListener === next) feedbackListener = null
  }
}

export function requestFeedback(): void {
  feedbackListener?.()
}
