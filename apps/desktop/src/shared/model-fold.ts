type FoldableModel = {
  id: string
  group?: string
  status?: 'current' | 'legacy'
}

type FoldRow<T> =
  { kind: 'model'; model: T } | { kind: 'older'; group: string; count: number; open: boolean }

export function foldModelMenu<T extends FoldableModel>(
  models: readonly T[],
  selectedIds: ReadonlySet<string>,
  openGroups: ReadonlySet<string>,
): FoldRow<T>[] {
  const order: string[] = []
  const grouped = new Map<string, T[]>()
  for (const model of models) {
    const key = model.group ?? ''
    const list = grouped.get(key)
    if (list) list.push(model)
    else {
      order.push(key)
      grouped.set(key, [model])
    }
  }
  const rows: FoldRow<T>[] = []
  for (const key of order) {
    const group = grouped.get(key) ?? []
    const current = group.filter((model) => model.status !== 'legacy')
    const legacy = group.filter((model) => model.status === 'legacy')
    const open = openGroups.has(key)
    const visibleLegacy = open ? legacy : legacy.filter((model) => selectedIds.has(model.id))
    for (const model of current) rows.push({ kind: 'model', model })
    for (const model of visibleLegacy) rows.push({ kind: 'model', model })
    if (legacy.length > 0) rows.push({ kind: 'older', group: key, count: legacy.length, open })
  }
  return rows
}

export function toggleGroup(open: ReadonlySet<string>, group: string): ReadonlySet<string> {
  const next = new Set(open)
  if (next.has(group)) next.delete(group)
  else next.add(group)
  return next
}
