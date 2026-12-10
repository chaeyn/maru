import type { AppIcon } from './app-icon'

export const DOCK_FACE_CHANNELS = {
  current: 'dock-face:current',
  face: 'dock-face:face',
  drawn: 'dock-face:drawn',
} as const

export const DOCK_FACE_PNG_MAX = 4 * 1024 * 1024

export type DockFaceBridge = {
  current(): Promise<string | null>
  onFace(listener: (bot: string | null) => void): () => void
  drawn(bot: string, icon: AppIcon, png: string): Promise<void>
}
