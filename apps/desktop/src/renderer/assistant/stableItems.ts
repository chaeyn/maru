const DEPTH = 3

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false
  const proto: unknown = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

export function sameValue(a: unknown, b: unknown, depth = DEPTH): boolean {
  if (Object.is(a, b)) return true
  if (depth <= 0) return false
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false
    for (let index = 0; index < a.length; index += 1) {
      if (!sameValue(a[index], b[index], depth - 1)) return false
    }
    return true
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const keys = Object.keys(a)
    if (keys.length !== Object.keys(b).length) return false
    for (const key of keys) {
      if (!Object.hasOwn(b, key) || !sameValue(a[key], b[key], depth - 1)) return false
    }
    return true
  }
  return false
}

export function reuseItems<T extends { key: string }>(previous: readonly T[], next: T[]): T[] {
  if (previous.length === 0) return next
  const byKey = new Map<string, T>()
  for (const item of previous) byKey.set(item.key, item)
  let changed = previous.length !== next.length
  const out = next.map((item, index) => {
    const before = byKey.get(item.key)
    const kept = before !== undefined && sameValue(before, item) ? before : item
    if (kept !== previous[index]) changed = true
    return kept
  })
  return changed ? out : (previous as T[])
}

export function reuseList<T>(previous: readonly T[], next: T[]): T[] {
  return sameValue(previous, next, 1) ? (previous as T[]) : next
}

export function reuseValue<T>(previous: T, next: T): T {
  return sameValue(previous, next) ? previous : next
}
