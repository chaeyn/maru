type ComposerFillTarget = { setText(text: string): void }

const targets = new Map<string, ComposerFillTarget>()
const listeners = new Set<() => void>()

function publish(): void {
  for (const listener of listeners) listener()
}

export const composerFill = {
  bind(key: string, target: ComposerFillTarget): () => void {
    targets.set(key, target)
    publish()
    return () => {
      if (targets.get(key) !== target) return
      targets.delete(key)
      publish()
    }
  },
  available(key: string): boolean {
    return targets.has(key)
  },
  fill(key: string, text: string): boolean {
    const target = targets.get(key)
    if (!target) return false
    target.setText(text)
    return true
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  },
}
