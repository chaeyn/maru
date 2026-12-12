type TranscriptEdit = { readonly start: number; readonly end: number; readonly text: string }

export function transcriptEdit(
  value: string,
  start: number,
  end: number,
  transcript: string,
): TranscriptEdit {
  const before = value.slice(0, start)
  const after = value.slice(end)
  const lead = before === '' || /\s$/.test(before) ? '' : ' '
  const trail = after === '' || /^\s/.test(after) ? '' : ' '
  return { start, end, text: `${lead}${transcript}${trail}` }
}
