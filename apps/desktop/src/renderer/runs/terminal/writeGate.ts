import {
  BACKGROUND_WRITE_INTERVAL_MS,
  SUSPENDED_OUTPUT_CAP_BYTES,
  type PaneActivity,
} from '../../../shared/pane-activity'

const textEncoder = new TextEncoder()

function utf8Bytes(text: string): number {
  return textEncoder.encode(text).length
}

type WriteGateSink = {
  write(data: string): void
  resync(): void
}

export class TerminalWriteGate {
  private activity: PaneActivity = 'foreground'
  private pending = ''
  private trimmed = false
  private timer: ReturnType<typeof setTimeout> | undefined

  constructor(
    private readonly sink: WriteGateSink,
    private readonly backgroundIntervalMs = BACKGROUND_WRITE_INTERVAL_MS,
    private readonly suspendedCapBytes = SUSPENDED_OUTPUT_CAP_BYTES,
  ) {}

  getActivity(): PaneActivity {
    return this.activity
  }

  setActivity(next: PaneActivity): void {
    if (next === this.activity) return
    const previous = this.activity
    this.activity = next
    if (previous === 'suspended' && next !== 'suspended') {
      this.resume()
      return
    }
    if (next === 'foreground') this.flush()
  }

  push(data: string): void {
    if (!data) return
    if (this.activity === 'foreground') {
      this.sink.write(data)
      return
    }
    this.pending += data
    if (this.activity === 'suspended') {
      this.trimPending()
      return
    }
    this.timer ??= setTimeout(() => {
      this.timer = undefined
      this.flush()
    }, this.backgroundIntervalMs)
  }

  dispose(): void {
    clearTimeout(this.timer)
    this.timer = undefined
    this.pending = ''
  }

  pendingBytes(): number {
    return utf8Bytes(this.pending)
  }

  private resume(): void {
    clearTimeout(this.timer)
    this.timer = undefined
    if (this.trimmed) {
      this.pending = ''
      this.trimmed = false
      this.sink.resync()
      return
    }
    this.flush()
  }

  private flush(): void {
    clearTimeout(this.timer)
    this.timer = undefined
    if (!this.pending) return
    const chunk = this.pending
    this.pending = ''
    this.sink.write(chunk)
  }

  private trimPending(): void {
    if (utf8Bytes(this.pending) <= this.suspendedCapBytes) return
    while (this.pending.length > 0 && utf8Bytes(this.pending) > this.suspendedCapBytes) {
      const drop = Math.max(1, Math.floor(this.pending.length / 4))
      this.pending = this.pending.slice(drop)
    }
    this.trimmed = true
  }
}
