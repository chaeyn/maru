import { APP_MARK_PATHS } from '../app-mark-paths'
import { inlineLogo } from './inline-logo'

type MarkSource =
  | { readonly kind: 'logo'; readonly id: string; readonly svg: string }
  | { readonly kind: 'brand'; readonly id: string; readonly svg: string }
  | { readonly kind: 'image'; readonly src: string }
  | { readonly kind: 'paths'; readonly paths: readonly string[] }
  | { readonly kind: 'letter'; readonly letter: string }

const SOURCES = import.meta.glob<string>('./vendor/apps/*.svg', {
  eager: true,
  query: '?raw',
  import: 'default',
})

const LOGOS: ReadonlyMap<string, string> = new Map(
  Object.entries(SOURCES).flatMap(([path, svg]) => {
    const id = path
      .split('/')
      .pop()
      ?.replace(/\.svg$/, '')
    return id ? [[id, inlineLogo(svg)] as const] : []
  }),
)

const BRANDS: readonly { readonly brand: string; readonly match: (id: string) => boolean }[] = [
  { brand: 'apple', match: (id) => id === 'iphone' || id === 'mac' || id.startsWith('icloud-') },
  { brand: 'google', match: (id) => id.startsWith('google-') || id.startsWith('gmail-') },
]

export function hasLogo(id: string): boolean {
  return LOGOS.has(id)
}

export function markSource(id: string, image: string | null = null): MarkSource {
  const own = LOGOS.get(id)
  if (own !== undefined) return { kind: 'logo', id, svg: own }
  const brand = BRANDS.find((entry) => entry.match(id))?.brand
  const branded = brand === undefined ? undefined : LOGOS.get(brand)
  if (brand !== undefined && branded !== undefined)
    return { kind: 'brand', id: brand, svg: branded }
  if (image !== null) return { kind: 'image', src: image }
  const paths = Object.hasOwn(APP_MARK_PATHS, id) ? APP_MARK_PATHS[id] : undefined
  if (paths !== undefined) return { kind: 'paths', paths }
  const letter =
    id
      .replace(/[^a-z0-9]/gi, '')
      .slice(0, 1)
      .toUpperCase() || '?'
  return { kind: 'letter', letter }
}
