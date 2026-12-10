const STREAM_GAP_MIN_MS = 33
const STREAM_GAP_MAX_MS = 250
const CHARS_PER_GAP_MS = 80

export function streamGapMs(draftLength: number): number {
  return Math.min(
    STREAM_GAP_MAX_MS,
    Math.max(STREAM_GAP_MIN_MS, Math.round(draftLength / CHARS_PER_GAP_MS)),
  )
}
