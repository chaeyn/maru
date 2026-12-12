export const MAX_LIGHTBOX_ZOOM = 8
export const FIT_EPSILON = 0.001
const KEYBOARD_ZOOM_FACTOR = 1.25
const PINCH_ZOOM_SENSITIVITY = 0.01
const MOUSE_WHEEL_ZOOM_SENSITIVITY = 0.002
const MOUSE_WHEEL_MIN_DELTA = 50
const TRACKPAD_GESTURE_HOLD_MS = 250
const LINE_DELTA_PX = 33
const PAGE_DELTA_PX = 120

export type Size = {
  readonly width: number
  readonly height: number
}

export type Point = {
  readonly x: number
  readonly y: number
}

type WheelInput = {
  readonly deltaX: number
  readonly deltaY: number
  readonly deltaMode: number
  readonly ctrlKey: boolean
}

type WheelContext = {
  readonly zoomed: boolean
  readonly lastTrackpadAt?: number | null
  readonly now?: number
}

type WheelClassification =
  | { readonly kind: 'zoom'; readonly factor: number; readonly source: 'pinch' | 'wheel' }
  | { readonly kind: 'pan'; readonly dx: number; readonly dy: number; readonly isTrackpad: true }
  | { readonly kind: 'ignore'; readonly isTrackpad: boolean }

export function computeFitScale(natural: Size, fitBox: Size): number {
  if (natural.width <= 0 || natural.height <= 0 || fitBox.width <= 0 || fitBox.height <= 0) {
    return 1
  }
  return Math.min(fitBox.width / natural.width, fitBox.height / natural.height, 1)
}

export function clampLightboxZoom(scale: number, fitScale: number): number {
  const min = Math.min(fitScale > 0 ? fitScale : 1, MAX_LIGHTBOX_ZOOM)
  if (!Number.isFinite(scale)) return min
  if (scale <= min + FIT_EPSILON) return min
  return Math.min(MAX_LIGHTBOX_ZOOM, Math.max(min, scale))
}

export function isAtFitZoom(scale: number, fitScale: number): boolean {
  const min = Math.min(fitScale > 0 ? fitScale : 1, MAX_LIGHTBOX_ZOOM)
  return scale <= min + FIT_EPSILON
}

export function doubleClickZoomTarget(scale: number, fitScale: number): number {
  if (!isAtFitZoom(scale, fitScale)) return fitScale
  return fitScale < 1 - FIT_EPSILON ? 1 : 2
}

export function stepLightboxZoom(
  scale: number,
  fitScale: number,
  step: 'in' | 'out' | 'reset',
): number {
  if (step === 'reset') return clampLightboxZoom(fitScale, fitScale)
  const next = step === 'in' ? scale * KEYBOARD_ZOOM_FACTOR : scale / KEYBOARD_ZOOM_FACTOR
  return clampLightboxZoom(next, fitScale)
}

export function clampPan(pan: Point, rendered: Size, viewport: Size): Point {
  const maxX = Math.max(0, (rendered.width - viewport.width) / 2)
  const maxY = Math.max(0, (rendered.height - viewport.height) / 2)
  return {
    x: maxX === 0 ? 0 : Math.min(maxX, Math.max(-maxX, pan.x)),
    y: maxY === 0 ? 0 : Math.min(maxY, Math.max(-maxY, pan.y)),
  }
}

export function zoomAroundPoint(
  pan: Point,
  oldScale: number,
  newScale: number,
  pointerFromCenter: Point,
): Point {
  if (oldScale <= 0 || newScale <= 0 || oldScale === newScale) return pan
  const ratio = newScale / oldScale
  return {
    x: pointerFromCenter.x - (pointerFromCenter.x - pan.x) * ratio,
    y: pointerFromCenter.y - (pointerFromCenter.y - pan.y) * ratio,
  }
}

function normalizeWheelDelta(delta: number, deltaMode: number): number {
  if (deltaMode === 1) return delta * LINE_DELTA_PX
  if (deltaMode === 2) return delta * PAGE_DELTA_PX
  return delta
}

function zoomFactorFromDelta(deltaY: number, sensitivity: number, maxAbsDelta: number): number {
  const clamped = Math.max(-maxAbsDelta, Math.min(maxAbsDelta, deltaY))
  return Math.exp(-clamped * sensitivity)
}

export function classifyWheelEvent(event: WheelInput, context: WheelContext): WheelClassification {
  const { deltaX, deltaY, deltaMode, ctrlKey } = event
  if (deltaX === 0 && deltaY === 0) return { kind: 'ignore', isTrackpad: false }

  if (ctrlKey) {
    if (deltaY === 0) return { kind: 'ignore', isTrackpad: false }
    const normalized = normalizeWheelDelta(deltaY, deltaMode)
    return {
      kind: 'zoom',
      factor: zoomFactorFromDelta(normalized, PINCH_ZOOM_SENSITIVITY, 60),
      source: 'pinch',
    }
  }

  if (deltaMode !== 0) {
    if (deltaY === 0) return { kind: 'ignore', isTrackpad: false }
    const normalized = normalizeWheelDelta(deltaY, deltaMode)
    return {
      kind: 'zoom',
      factor: zoomFactorFromDelta(normalized, MOUSE_WHEEL_ZOOM_SENSITIVITY, 240),
      source: 'wheel',
    }
  }

  const inTrackpadGesture =
    context.lastTrackpadAt != null &&
    context.now != null &&
    context.now >= context.lastTrackpadAt &&
    context.now - context.lastTrackpadAt <= TRACKPAD_GESTURE_HOLD_MS

  const looksLikeTrackpad =
    inTrackpadGesture ||
    deltaX !== 0 ||
    !Number.isInteger(deltaY) ||
    Math.abs(deltaY) < MOUSE_WHEEL_MIN_DELTA

  if (looksLikeTrackpad) {
    if (!context.zoomed) return { kind: 'ignore', isTrackpad: true }
    return {
      kind: 'pan',
      dx: deltaX === 0 ? 0 : -deltaX,
      dy: deltaY === 0 ? 0 : -deltaY,
      isTrackpad: true,
    }
  }

  return {
    kind: 'zoom',
    factor: zoomFactorFromDelta(deltaY, MOUSE_WHEEL_ZOOM_SENSITIVITY, 240),
    source: 'wheel',
  }
}

type LightboxZoomKey = 'in' | 'out' | 'reset'

type KeyInput = Pick<KeyboardEvent, 'key' | 'code' | 'metaKey' | 'ctrlKey' | 'altKey'>

export function matchLightboxZoomKey(event: KeyInput, platform: string): LightboxZoomKey | null {
  if (event.altKey) return null
  const primary =
    platform === 'darwin' ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
  if (!primary) return null
  if (
    event.key === '=' ||
    event.key === '+' ||
    event.code === 'Equal' ||
    event.code === 'NumpadAdd'
  ) {
    return 'in'
  }
  if (
    event.key === '-' ||
    event.key === '_' ||
    event.code === 'Minus' ||
    event.code === 'NumpadSubtract'
  ) {
    return 'out'
  }
  if (
    event.key === '0' ||
    event.key === ')' ||
    event.code === 'Digit0' ||
    event.code === 'Numpad0'
  ) {
    return 'reset'
  }
  return null
}
