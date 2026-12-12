type PreviewWork = {
  block: number
  inline: number
  line: number
}

let tracking = false
const work: PreviewWork = { block: 0, inline: 0, line: 0 }

export function setPreviewWorkTracking(enabled: boolean): void {
  tracking = enabled
  work.block = 0
  work.inline = 0
  work.line = 0
}

export function notePreviewWork(kind: keyof PreviewWork, amount: number): void {
  if (!tracking || amount <= 0) return
  work[kind] += amount
}

export function takePreviewWork(): PreviewWork {
  const taken = { block: work.block, inline: work.inline, line: work.line }
  work.block = 0
  work.inline = 0
  work.line = 0
  return taken
}
