type ComposerListEdit = {
  start: number
  end: number
  text: string
}

const TASK_RE = /^([ \t]*)([-*+]) \[([ xX])\] /
const BULLET_RE = /^([ \t]*)([-*+]) /
const ORDERED_RE = /^([ \t]*)(\d+)([.)]) /

type ParsedMarker = {
  markerLength: number
  nextMarker: string
}

function parseMarker(line: string): ParsedMarker | null {
  const task = TASK_RE.exec(line)
  if (task) {
    const indent = task[1] ?? ''
    const bullet = task[2] ?? '-'
    return {
      markerLength: task[0].length,
      nextMarker: `${indent}${bullet} [ ] `,
    }
  }

  const bullet = BULLET_RE.exec(line)
  if (bullet) {
    const indent = bullet[1] ?? ''
    const char = bullet[2] ?? '-'
    return {
      markerLength: bullet[0].length,
      nextMarker: `${indent}${char} `,
    }
  }

  const ordered = ORDERED_RE.exec(line)
  if (ordered) {
    const indent = ordered[1] ?? ''
    const n = Number(ordered[2])
    const delim = ordered[3] ?? '.'
    if (!Number.isFinite(n)) return null
    return {
      markerLength: ordered[0].length,
      nextMarker: `${indent}${n + 1}${delim} `,
    }
  }

  return null
}

export function continueComposerList(
  value: string,
  selectionStart: number,
  selectionEnd: number = selectionStart,
): ComposerListEdit | null {
  if (selectionStart !== selectionEnd) return null

  const cursor = selectionStart
  const lineStart = value.lastIndexOf('\n', cursor - 1) + 1
  const newlineAt = value.indexOf('\n', cursor)
  const lineEnd = newlineAt === -1 ? value.length : newlineAt
  const line = value.slice(lineStart, lineEnd)

  const parsed = parseMarker(line)
  if (!parsed) return null

  if (cursor < lineStart + parsed.markerLength) return null

  const afterMarker = line.slice(parsed.markerLength)
  if (afterMarker.trim() === '') {
    return { start: lineStart, end: lineEnd, text: '' }
  }

  return {
    start: cursor,
    end: cursor,
    text: `\n${parsed.nextMarker}`,
  }
}

export function applyComposerTextEdit(element: HTMLTextAreaElement, edit: ComposerListEdit): void {
  element.focus()
  element.setSelectionRange(edit.start, edit.end)

  const exec =
    typeof document.execCommand === 'function' ? document.execCommand.bind(document) : null
  let applied = false
  if (exec) {
    if (edit.text === '') {
      applied = edit.start === edit.end ? true : exec('delete')
    } else {
      applied = exec('insertText', false, edit.text)
    }
  }

  if (!applied) {
    const next = element.value.slice(0, edit.start) + edit.text + element.value.slice(edit.end)
    const cursor = edit.start + edit.text.length
    element.value = next
    element.setSelectionRange(cursor, cursor)
    element.dispatchEvent(
      new InputEvent('input', { bubbles: true, data: edit.text, inputType: 'insertText' }),
    )
  }
}
