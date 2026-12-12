type TerminalSelection = {
  hasSelection(): boolean
  getSelection(): string
}

type TerminalPasteTarget = {
  paste(data: string): void
}

export function copyTerminalSelection(
  term: TerminalSelection,
  writeText: (text: string) => Promise<void>,
): boolean {
  if (!term.hasSelection()) return false
  const text = term.getSelection()
  if (!text) return false
  void writeText(text)
  return true
}

export function pasteTerminalText(term: TerminalPasteTarget, text: string): void {
  if (!text) return
  term.paste(text)
}

export function textFromPasteEvent(event: Pick<ClipboardEvent, 'clipboardData'>): string {
  const data = event.clipboardData
  if (!data) return ''
  return data.getData('text/plain') || data.getData('text') || ''
}
