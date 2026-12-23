/**
 * prepareStyle (design §6.4), for every user-supplied style (the generic one skips it):
 * relative assets (legacy `fixRelativeAssets`, `isAbsoluteUrl`), custom protocols, attribution
 * HTML, then sanitize + validate against the pinned style-spec.
 */
import { validateStyleMin, type StyleSpecification } from '@maplibre/maplibre-gl-style-spec'
import type { MessageKey } from '../i18n'
import { FALLBACK_GLYPHS } from './generic'

export interface StyleWarning {
  level: 'info' | 'warn'
  key: MessageKey
  vars?: Record<string, string | number>
}

export interface PrepareContext {
  /** URL of the style (URL styles): base for relative glyphs/sprite/sources */
  baseUrl?: string
  /** MapLibre version, for the "newer properties" message */
  maplibreVersion?: string
}

export interface PreparedStyle {
  style: StyleSpecification
  warnings: StyleWarning[]
  /** validation errors left after sanitizing (first ones only) */
  errors: string[]
}

/** Legacy rule: what counts as absolute for glyphs/sprite. */
export const isAbsoluteUrl = (u: string | undefined): boolean => /^(https?:|mapbox:)/i.test(u ?? '')

const ALLOWED_SOURCE_SCHEMES = /^(https?|pmtiles):/i
const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i

/**
 * Resolves a possibly relative URL against `base`, keeping `{fontstack}`, `{range}`, `{z}`…
 * tokens intact (URL() would percent-encode the braces).
 */
export function resolveRelative(url: string, base: string): string {
  const tokens: string[] = []
  const masked = url.replace(/\{[^}]*\}/g, (m) => {
    tokens.push(m)
    return `__MVTC_TOKEN_${tokens.length - 1}__`
  })
  let resolved: string
  try {
    resolved = new URL(masked, base).href
  } catch {
    return url
  }
  return resolved.replace(/__MVTC_TOKEN_(\d+)__/g, (_, i: string) => tokens[Number(i)] ?? '')
}

type SpriteSpec = NonNullable<StyleSpecification['sprite']>

/**
 * Relative glyphs/sprite/source URLs. With a base URL they are resolved against it. Without one
 * (local file or bundled example), a relative `glyphs` is replaced by the fallback glyphs — an
 * unreachable glyphs URL silently blocks *all* rendering, not only labels (measured in the legacy
 * page) — and a relative `sprite` is removed.
 */
export function fixRelativeAssets(style: StyleSpecification, ctx: PrepareContext = {}): StyleWarning[] {
  const warnings: StyleWarning[] = []
  const base = ctx.baseUrl
  if (style.glyphs && !isAbsoluteUrl(style.glyphs)) {
    if (base) style.glyphs = resolveRelative(style.glyphs, base)
    else {
      style.glyphs = FALLBACK_GLYPHS
      warnings.push({ level: 'warn', key: 'err.glyphsFallback' })
    }
  }
  if (style.sprite) {
    const fixOne = (u: string): string | undefined =>
      isAbsoluteUrl(u) ? u : base ? resolveRelative(u, base) : undefined
    if (typeof style.sprite === 'string') {
      const fixed = fixOne(style.sprite)
      if (fixed) style.sprite = fixed
      else delete style.sprite
    } else {
      const kept = (style.sprite as Exclude<SpriteSpec, string>).flatMap((s) => {
        const fixed = fixOne(s.url)
        return fixed ? [{ ...s, url: fixed }] : []
      })
      if (kept.length) style.sprite = kept
      else delete style.sprite
    }
    if (!style.sprite) warnings.push({ level: 'warn', key: 'err.spriteRemoved' })
  }
  if (base) {
    for (const src of Object.values(style.sources ?? {})) {
      const s = src as { url?: string; tiles?: string[]; data?: unknown }
      if (s.url && !HAS_SCHEME.test(s.url)) s.url = resolveRelative(s.url, base)
      if (Array.isArray(s.tiles)) s.tiles = s.tiles.map((t) => (HAS_SCHEME.test(t) ? t : resolveRelative(t, base)))
      if (typeof s.data === 'string' && !HAS_SCHEME.test(s.data)) s.data = resolveRelative(s.data, base)
    }
  }
  return warnings
}

/**
 * Removes the sources whose url/tiles use a scheme other than http(s)/pmtiles (e.g. cartes.app
 * `dem-shared://`), and the layers that use them. MapLibre otherwise fails on them silently and
 * floods the console.
 */
export function stripCustomProtocols(style: StyleSpecification): StyleWarning[] {
  const removed = new Map<string, string>()
  for (const [id, src] of Object.entries(style.sources ?? {})) {
    const s = src as { url?: string; tiles?: string[]; data?: unknown }
    const urls = [s.url, ...(s.tiles ?? []), typeof s.data === 'string' ? s.data : undefined].filter(
      (u): u is string => typeof u === 'string',
    )
    const bad = urls.find((u) => HAS_SCHEME.test(u) && !ALLOWED_SOURCE_SCHEMES.test(u))
    if (bad) removed.set(id, bad.split(':')[0] ?? bad)
  }
  if (!removed.size) return []
  for (const id of removed.keys()) delete style.sources[id]
  const before = style.layers.length
  style.layers = style.layers.filter((l) => !('source' in l) || !removed.has(l.source as string))
  if (style.terrain && removed.has(style.terrain.source)) delete style.terrain
  const protocols = [...new Set(removed.values())].map((p) => `${p}://`).join(', ')
  return [
    {
      level: 'info',
      key: 'err.customProtocols',
      vars: { n: removed.size, protocols, layers: before - style.layers.length },
    },
  ]
}

/**
 * Keeps only text and plain `<a href="http(s)://…">` links in an attribution (it is HTML by spec
 * and maplibre renders it as HTML). `httpsOnly` also turns http: links into text (the demo).
 */
export function sanitizeAttribution(html: string, httpsOnly = false): string {
  let out = ''
  let openLinks = 0
  for (const part of html.split(/(<[^>]*>)/)) {
    if (!part.startsWith('<')) {
      out += part.replace(/[<>]/g, '')
      continue
    }
    const open = /^<a\s[^>]*href\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>$/i.exec(part)
    const href = open ? (open[1] ?? open[2] ?? '') : ''
    if (open && (httpsOnly ? /^https:\/\//i : /^https?:\/\//i).test(href)) {
      out += `<a href="${href.replace(/["<>]/g, encodeURIComponent)}" target="_blank" rel="noopener noreferrer">`
      openLinks++
    } else if (/^<\/a\s*>$/i.test(part) && openLinks > 0) {
      out += '</a>'
      openLinks--
    }
  }
  return out + '</a>'.repeat(openLinks)
}

export function sanitizeAttributions(style: StyleSpecification): StyleWarning[] {
  let changed = false
  for (const src of Object.values(style.sources ?? {})) {
    const s = src as { attribution?: string }
    if (typeof s.attribution === 'string') {
      const clean = sanitizeAttribution(s.attribution)
      const norm = (h: string) => h.replace(/\s+(target|rel)\s*=\s*("[^"]*"|'[^']*')/gi, '').replace(/'/g, '"')
      if (norm(clean) !== norm(s.attribution)) changed = true
      s.attribution = clean
    }
  }
  return changed ? [{ level: 'info', key: 'err.attribution' }] : []
}

const PROP_ERROR = /^layers\[(\d+)\]\.(layout|paint)\.([\w-]+):/

/**
 * Removes paint/layout properties that the pinned style-spec rejects (unknown or newer
 * properties and expressions), then validates again (generalises fetch-prod-style.mjs).
 */
export function sanitizeStyle(style: StyleSpecification): { removed: string[]; errors: string[] } {
  const removed: string[] = []
  let errors: string[] = []
  for (let i = 0; i < 5; i++) {
    errors = validateStyleMin(style).map((e) => e.message)
    const toStrip = errors.map((e) => PROP_ERROR.exec(e)).filter((m): m is RegExpExecArray => !!m)
    if (!toStrip.length) break
    for (const [, idx, section, prop] of toStrip) {
      const layer = style.layers[Number(idx)] as unknown as Record<string, Record<string, unknown> | undefined>
      const props = layer?.[section!]
      if (props && prop! in props) {
        delete props[prop!]
        removed.push(prop!)
      }
    }
  }
  return { removed: [...new Set(removed)], errors }
}

/** Checks that a parsed JSON looks like a style before going further. */
export function looksLikeStyle(v: unknown): v is StyleSpecification {
  return (
    typeof v === 'object' &&
    v !== null &&
    (v as StyleSpecification).version === 8 &&
    typeof (v as StyleSpecification).sources === 'object' &&
    Array.isArray((v as StyleSpecification).layers)
  )
}

export function prepareStyle(raw: StyleSpecification, ctx: PrepareContext = {}): PreparedStyle {
  const style = structuredClone(raw)
  const warnings: StyleWarning[] = [...fixRelativeAssets(style, ctx), ...stripCustomProtocols(style)]
  warnings.push(...sanitizeAttributions(style))
  const { removed, errors } = sanitizeStyle(style)
  if (removed.length) {
    warnings.push({
      level: 'warn',
      key: 'err.newerProps',
      vars: { n: removed.length, version: ctx.maplibreVersion ?? '', props: removed.join(', ') },
    })
  }
  return { style, warnings, errors: errors.slice(0, 5) }
}
