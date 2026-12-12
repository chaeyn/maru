import { AVATAR_IDS, type AvatarId } from '../../shared/bot-appearance'

type Ellipse = { cx: number; cy: number; rx: number; ry: number; transform?: string }
type Circle = { cx: number; cy: number; r: number }

type AvatarShape = { body: string; eyes: Ellipse[]; highlights: Circle[] }

const SOURCES = import.meta.glob<string>('./bot-avatars/avatar-*.svg', {
  eager: true,
  query: '?raw',
  import: 'default',
})

function attributes(tag: string): Record<string, string> {
  return Object.fromEntries(
    Array.from(tag.matchAll(/([a-z-]+)="([^"]*)"/g), (match) => [match[1], match[2]]),
  )
}

function parts(svg: string, part: string): Record<string, string>[] {
  return Array.from(svg.matchAll(new RegExp(`<[a-z]+ data-part="${part}"[^>]*>`, 'g')), (match) =>
    attributes(match[0]),
  )
}

function parseShape(svg: string): AvatarShape {
  return {
    body: parts(svg, 'body')[0]?.d ?? '',
    eyes: parts(svg, 'eye').map((eye) => ({
      cx: Number(eye.cx),
      cy: Number(eye.cy),
      rx: Number(eye.rx),
      ry: Number(eye.ry),
      transform: eye.transform,
    })),
    highlights: parts(svg, 'highlight').map((spot) => ({
      cx: Number(spot.cx),
      cy: Number(spot.cy),
      r: Number(spot.r),
    })),
  }
}

export const AVATAR_SHAPES = Object.fromEntries(
  AVATAR_IDS.map((id, index) => {
    const file = `./bot-avatars/avatar-${String(index + 1).padStart(2, '0')}.svg`
    return [id, parseShape(SOURCES[file] ?? '')]
  }),
) as Record<AvatarId, AvatarShape>
