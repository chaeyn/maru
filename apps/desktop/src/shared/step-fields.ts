type StepWire = {
  summary: string
  arguments?: string
  result?: string
}

export function stepBodies(row: StepWire): { input: string | null; output: string | null } {
  const args = row.arguments?.trim() ?? ''
  const result = row.result?.trim() ?? ''
  const summary = row.summary.trim()
  if (args.length > 0 && args !== '{}') {
    return { input: row.arguments?.trim() ?? args, output: textOrNull(result || summary) }
  }
  if (isJsonObject(summary)) {
    return { input: row.summary, output: textOrNull(result) }
  }
  return { input: null, output: textOrNull(result || summary) }
}

function textOrNull(value: string): string | null {
  return value.length > 0 ? value : null
}

function isJsonObject(value: string): boolean {
  if (!value.startsWith('{')) return false
  try {
    const parsed = JSON.parse(value) as unknown
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
  } catch {
    return false
  }
}
