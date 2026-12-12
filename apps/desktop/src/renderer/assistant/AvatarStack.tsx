import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { AgentAvatar, type AvatarSize } from './Avatar'

type StackMember = { id: string; name: string }

type Departing = { member: StackMember; index: number }

function sameIds(a: readonly StackMember[], b: readonly StackMember[]): boolean {
  return a.length === b.length && a.every((member, index) => member.id === b[index]?.id)
}

function useDeparting(members: readonly StackMember[]) {
  const [state, setState] = useState<{
    members: readonly StackMember[]
    departing: readonly Departing[]
  }>(() => ({ members, departing: [] }))
  let { departing } = state
  if (!sameIds(state.members, members)) {
    const present = new Set(members.map((member) => member.id))
    departing = [
      ...state.departing.filter(({ member }) => !present.has(member.id)),
      ...state.members.flatMap((member, index) =>
        present.has(member.id) ? [] : [{ member, index }],
      ),
    ]
    setState({ members, departing })
  }
  const finish = useCallback((id: string) => {
    setState((current) => ({
      ...current,
      departing: current.departing.filter(({ member }) => member.id !== id),
    }))
  }, [])
  return { departing, finish }
}

function StackItem({
  member,
  size,
  layer,
  entering,
  onDeparted,
}: {
  member: StackMember
  size: AvatarSize
  layer: number
  entering: boolean
  onDeparted?: (id: string) => void
}) {
  const ref = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    if (!onDeparted) return
    const animations = ref.current?.getAnimations?.() ?? []
    if (animations.length === 0) {
      onDeparted(member.id)
      return
    }
    let live = true
    void Promise.allSettled(animations.map((animation) => animation.finished)).then(() => {
      if (live) onDeparted(member.id)
    })
    return () => {
      live = false
    }
  }, [member.id, onDeparted])
  return (
    <span
      ref={ref}
      className="avatar-stack-item"
      data-entering={entering ? '' : undefined}
      data-departing={onDeparted ? '' : undefined}
      style={{ zIndex: layer }}
    >
      <AgentAvatar id={member.id} name={member.name} size={size} />
    </span>
  )
}

export function AvatarStack({
  members,
  size,
  max,
}: {
  members: readonly StackMember[]
  size: AvatarSize
  max?: number
}) {
  const shown = max === undefined ? members : members.slice(0, max)
  const overflow = members.length - shown.length
  const [initial] = useState(() => new Set(shown.map((member) => member.id)))
  const { departing, finish } = useDeparting(shown)
  const slots = shown.map((member) => ({ member, leaving: false }))
  for (const { member, index } of departing) {
    slots.splice(Math.min(index, slots.length), 0, { member, leaving: true })
  }
  return (
    <span className="avatar-stack" data-size={size} aria-hidden="true">
      {slots.map(({ member, leaving }, index) => (
        <StackItem
          key={member.id}
          member={member}
          size={size}
          layer={slots.length - index}
          entering={!initial.has(member.id)}
          onDeparted={leaving ? finish : undefined}
        />
      ))}
      {overflow > 0 && <span className="avatar-stack-more">+{String(overflow)}</span>}
    </span>
  )
}
