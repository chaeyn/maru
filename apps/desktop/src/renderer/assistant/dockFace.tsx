import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import colorIcon from '../../../build/icon.png?url'
import outlineIcon from '../../../build/app-icons/outline.png?url'
import darkOutlineIcon from '../../../build/app-icons/dark-outline.png?url'
import type { AppIcon } from '../../shared/app-icon'
import type { AvatarId, ResolvedBotAppearance } from '../../shared/bot-appearance'
import type { DockFaceBridge } from '../../shared/dock-face'
import { CharacterAvatarIcon } from './avatars'
import { botAppearanceStore } from './botAppearance'
import { appearanceStore } from './settings'

const SVG_NS = 'http://www.w3.org/2000/svg'
const CANVAS = 1024

export const DOCK_FACE_DISC = { cx: 788, cy: 788, r: 212, outline: 12, avatar: 0.82 } as const

const ICON_URLS: Record<AppIcon, string> = {
  color: colorIcon,
  outline: outlineIcon,
  'dark-outline': darkOutlineIcon,
}

type Face = Pick<ResolvedBotAppearance, 'avatarId' | 'colorSlot'>

export function avatarMarkup({
  avatarId,
  colorSlot,
}: {
  avatarId: AvatarId
  colorSlot: number
}): string {
  const host = document.createElement('div')
  const root = createRoot(host)
  flushSync(() =>
    root.render(<CharacterAvatarIcon id={avatarId} colorSlot={colorSlot} animated={false} />),
  )
  const svg = host.querySelector('svg')
  svg?.setAttribute('xmlns', SVG_NS)
  const markup = svg?.outerHTML ?? ''
  root.unmount()
  return markup
}

export function dockFaceSvg(avatar: string): string {
  const { cx, cy, r, outline } = DOCK_FACE_DISC
  const size = Math.round(r * 2 * DOCK_FACE_DISC.avatar)
  const inner = avatar.replace(
    /^<svg\b/,
    `<svg x="${cx - size / 2}" y="${cy - size / 2}" width="${size}" height="${size}"`,
  )
  return [
    `<svg xmlns="${SVG_NS}" viewBox="0 0 ${CANVAS} ${CANVAS}" width="${CANVAS}" height="${CANVAS}">`,
    `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#ffffff" stroke="rgb(0 0 0 / 0.14)" stroke-width="${outline}"/>`,
    inner,
    '</svg>',
  ].join('')
}

async function loadImage(src: string): Promise<HTMLImageElement> {
  const image = new Image()
  image.src = src
  await image.decode()
  return image
}

export async function drawDockFace(icon: AppIcon, face: Face): Promise<string> {
  const svg = dockFaceSvg(avatarMarkup(face))
  const [base, overlay] = await Promise.all([
    loadImage(ICON_URLS[icon]),
    loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`),
  ])
  const canvas = document.createElement('canvas')
  canvas.width = CANVAS
  canvas.height = CANVAS
  const context = canvas.getContext('2d')
  if (!context) throw new Error('no 2d canvas')
  context.drawImage(base, 0, 0, CANVAS, CANVAS)
  context.drawImage(overlay, 0, 0, CANVAS, CANVAS)
  return canvas.toDataURL('image/png')
}

export function startDockFace({
  bridge,
  draw = drawDockFace,
}: {
  bridge: DockFaceBridge
  draw?: (icon: AppIcon, face: Face) => Promise<string>
}): () => void {
  let bot: string | null = null
  let drawnKey: string | null = null
  let stopped = false

  const refresh = () => {
    if (stopped || bot === null) {
      drawnKey = null
      return
    }
    const icon = appearanceStore.get().appIcon
    const { avatarId, colorSlot } = botAppearanceStore.resolve(bot, '')
    const key = `${bot}\n${icon}\n${avatarId}\n${String(colorSlot)}`
    if (key === drawnKey) return
    drawnKey = key
    const target = bot
    draw(icon, { avatarId, colorSlot }).then(
      (png) => {
        if (drawnKey === key) void bridge.drawn(target, icon, png)
      },
      () => {
        if (drawnKey === key) drawnKey = null
      },
    )
  }

  const show = (next: string | null) => {
    bot = next
    refresh()
  }

  const offFace = bridge.onFace(show)
  const offIcon = appearanceStore.subscribe(refresh)
  const offLook = botAppearanceStore.subscribe(refresh)
  void bridge.current().then((current) => {
    if (bot === null) show(current)
  })
  return () => {
    stopped = true
    offFace()
    offIcon()
    offLook()
  }
}
