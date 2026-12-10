import { CATCH_UP_AWAY_MINUTES, type CatchUp } from '@chaeyn/maru-protocol'
import { useCallback, useEffect, useState } from 'react'
import type { CatchUpApi } from '../../shared/catch-up'
import { useServerFeature } from '../update/useServerFeature'
import { awayClock } from './away'
import { isFake } from './demoMode'
import { createFakeCatchUpApi, type FakeCatchUpKind } from './fakeCatchUp'

let override: CatchUpApi | null = null
let awayOverride: (() => number) | null = null
let fake: CatchUpApi | null = null

export function setCatchUpApi(
  api: CatchUpApi | null,
  awayMinutes: (() => number) | null = null,
): void {
  override = api
  awayOverride = awayMinutes
}

export function fakeCatchUpKind(): FakeCatchUpKind | null {
  if (typeof window === 'undefined') return null
  const query = new URLSearchParams(window.location.search)
  if (!isFake(query.get('fake'))) return null
  const kind = query.get('fakeCatchUp')
  return kind === 'model' || kind === 'structure' ? kind : null
}

function catchUpApi(): CatchUpApi | null {
  if (override) return override
  const kind = fakeCatchUpKind()
  if (kind) return (fake ??= createFakeCatchUpApi(kind))
  return window.maru?.catchUp ?? null
}

function awayMinutes(): number {
  if (awayOverride) return awayOverride()
  if (fakeCatchUpKind()) return 95
  return awayClock().awayMinutes()
}

type Target = { readonly key: string; readonly after: number }

export function useCatchUp(
  sessionKey: string | null,
  after: number | null,
): { view: CatchUp | null; dismiss(): void } {
  const ready = useServerFeature('conversation.catchUp').kind === 'ready'
  const [target, setTarget] = useState<Target | null>(null)
  const [shown, setShown] = useState<(Target & { view: CatchUp }) | null>(null)
  if (
    sessionKey !== null &&
    after !== null &&
    (target?.key !== sessionKey || target.after !== after)
  ) {
    setTarget({ key: sessionKey, after })
    setShown(null)
  }
  useEffect(() => {
    const api = catchUpApi()
    if (!ready || !target || !api) return
    const away = awayMinutes()
    if (away < CATCH_UP_AWAY_MINUTES) return
    let live = true
    void api.get(target.key, target.after, away).then((result) => {
      if (live && result.ok && result.value) setShown({ ...target, view: result.value })
    })
    return () => {
      live = false
    }
  }, [ready, target])
  const dismiss = useCallback(() => {
    if (!shown) return
    setShown(null)
    void catchUpApi()?.dismiss(shown.key, shown.after)
  }, [shown])
  const current =
    shown &&
    target &&
    shown.key === sessionKey &&
    shown.key === target.key &&
    shown.after === target.after
  return { view: current ? shown.view : null, dismiss }
}
