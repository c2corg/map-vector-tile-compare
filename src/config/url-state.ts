/**
 * Share URL (design §8): the config as readable hash params, e.g.
 *   #map=12.00/45.93000/6.88000&mode=swipe&a=https://x/base.pmtiles&a.style=generic&b=…&diff=b-only
 * plus the legacy forms of the cartes.app compare page: `#z/lat/lon`, and
 * `?pmtilesBaseUrl=`, `?pmtilesAfterUrl=`, `?style=prod`, `?lon&lat&z`.
 *
 * Local files are never encoded: a file side becomes `a=file:<name>` (a hint only).
 */
import { parseCompareConfig, defaultConfig, ConfigError } from './parse'
import type { CompareConfig, SideConfig, StyleConfig, TileSourceConfig, ViewState } from './types'

export const CARTES_APP_EXAMPLE = 'cartes-app-outdoors'

export interface HashState {
  view?: ViewState
  /** present when the hash (or legacy query) carries a/b sources */
  config?: CompareConfig
  lang?: string
  /** validation errors, shown in the status log */
  errors: string[]
  /** true when the config came from the legacy query string */
  legacy: boolean
}

/** Splits `a=1&b=2` without URLSearchParams, which would turn `+` into a space. */
function splitParams(s: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const part of s.split('&')) {
    if (!part) continue
    const i = part.indexOf('=')
    const k = i < 0 ? part : part.slice(0, i)
    const v = i < 0 ? '' : part.slice(i + 1)
    try {
      out.set(decodeURIComponent(k), decodeURIComponent(v))
    } catch {
      // malformed escape: ignore this param
    }
  }
  return out
}

/** encodeURIComponent, but keeps URL punctuation readable (`/`, `:`, `{}` …). `&#%+` stay encoded. */
export function encodeValue(v: string): string {
  return encodeURIComponent(v).replace(/%(2F|3A|7B|7D|40|2C|3F|3D|24|21|27|28|29|2A|3B)/gi, (m) =>
    decodeURIComponent(m),
  )
}

/** Parses a legacy `#z/lat/lon` or a `map=z/lat/lon[/bearing[/pitch]]` value. */
export function parseMapValue(v: string): ViewState | undefined {
  const m = /^(-?[\d.]+)\/(-?[\d.]+)\/(-?[\d.]+)(?:\/(-?[\d.]+))?(?:\/(-?[\d.]+))?$/.exec(v)
  if (!m) return undefined
  const [zoom, lat, lng] = [m[1], m[2], m[3]].map(Number) as [number, number, number]
  if (![zoom, lat, lng].every(Number.isFinite)) return undefined
  const view: ViewState = { zoom, lat, lng }
  if (m[4]) view.bearing = Number(m[4])
  if (m[5]) view.pitch = Number(m[5])
  return view
}

export function formatMapValue(v: ViewState): string {
  let s = `${v.zoom.toFixed(2)}/${v.lat.toFixed(5)}/${v.lng.toFixed(5)}`
  if (v.bearing || v.pitch) s += `/${(v.bearing ?? 0).toFixed(1)}`
  if (v.pitch) s += `/${v.pitch.toFixed(0)}`
  return s
}

function tilesFromParam(v: string | undefined, format?: string, enc?: string): TileSourceConfig {
  if (!v || v === 'none') return { kind: 'none' }
  if (v.startsWith('file:')) return { kind: 'file', file: { name: v.slice(5), size: 0, lastModified: 0 } }
  const t: Record<string, unknown> = { kind: 'url', url: v }
  if (format) t.format = format
  if (enc) t.encoding = enc
  return t as TileSourceConfig
}

function styleFromParam(v: string | undefined): StyleConfig {
  if (!v || v === 'generic') return { kind: 'generic' }
  if (v.startsWith('example:')) return { kind: 'example', id: v.slice(8) }
  if (v.startsWith('file:')) return { kind: 'file', file: { name: v.slice(5), size: 0, lastModified: 0 } }
  return { kind: 'url', url: v }
}

function sideFromParams(p: Map<string, string>, k: 'a' | 'b'): Record<string, unknown> {
  const r = p.get(`${k}.replace`)
  return {
    tiles: tilesFromParam(p.get(k), p.get(`${k}.format`), p.get(`${k}.enc`)),
    style: styleFromParam(p.get(`${k}.style`)),
    replace: !r || r === 'auto' ? { mode: 'auto' } : r === 'none' ? { mode: 'none' } : { mode: 'source', sourceId: r },
    label: p.get(`${k}.label`),
  }
}

/**
 * Reads the page hash (and legacy query string). `base` resolves relative URLs.
 */
export function parseHash(hash: string, search = '', base?: string): HashState {
  const state: HashState = { errors: [], legacy: false }
  const h = hash.replace(/^#/, '')
  const legacyView = parseMapValue(h)
  const p = legacyView ? new Map<string, string>() : splitParams(h)
  const q = new URLSearchParams(search)

  const mapValue = p.get('map')
  state.view = legacyView ?? (mapValue ? parseMapValue(mapValue) : undefined)
  if (!state.view && q.has('lat') && q.has('lon')) {
    const view = { lat: Number(q.get('lat')), lng: Number(q.get('lon')), zoom: Number(q.get('z') ?? '12') }
    if ([view.lat, view.lng, view.zoom].every(Number.isFinite)) state.view = view
  }
  const lang = p.get('lang') ?? q.get('lang') ?? undefined
  if (lang) state.lang = lang

  let raw: Record<string, unknown> | undefined
  if (p.has('a') || p.has('b') || p.has('a.style') || p.has('b.style')) {
    const hide = p.get('hide')
    const diff = p.get('diff')
    raw = {
      v: 1,
      a: sideFromParams(p, 'a'),
      b: sideFromParams(p, 'b'),
      mode: p.get('mode'),
      diff: diff
        ? { enabled: true, direction: diff, polygons: p.get('diff.polygons') === '1' }
        : { enabled: false, polygons: p.get('diff.polygons') === '1' },
      hiddenSourceLayers: hide ? hide.split(',').map((s) => decodeURIComponent(s)) : [],
    }
  } else if (q.has('pmtilesBaseUrl') || q.has('pmtilesAfterUrl') || q.get('style') === 'prod') {
    state.legacy = true
    const st = q.get('style') === 'prod' ? { kind: 'example', id: CARTES_APP_EXAMPLE } : { kind: 'generic' }
    const legacySide = (u: string | null) => ({
      tiles: u ? { kind: 'url', url: u } : { kind: 'none' },
      style: st,
      replace: { mode: 'auto' },
    })
    raw = { v: 1, a: legacySide(q.get('pmtilesBaseUrl')), b: legacySide(q.get('pmtilesAfterUrl')) }
  }
  if (raw) {
    const cfg = parseCompareConfig(raw, base)
    if (cfg instanceof ConfigError) state.errors.push(cfg.message)
    else {
      if (state.view) cfg.view = state.view
      state.config = cfg
    }
  }
  return state
}

function sideParams(s: SideConfig, k: 'a' | 'b', out: [string, string][]): void {
  const t = s.tiles
  if (t.kind === 'url') {
    out.push([k, encodeValue(t.url)])
    if (t.format) out.push([`${k}.format`, t.format])
    if (t.encoding) out.push([`${k}.enc`, t.encoding])
  } else if (t.kind === 'file') out.push([k, encodeValue(`file:${t.file.name}`)])
  else out.push([k, 'none'])
  const st = s.style
  const styleValue =
    st.kind === 'generic'
      ? 'generic'
      : st.kind === 'example'
        ? `example:${st.id}`
        : st.kind === 'file'
          ? `file:${st.file.name}`
          : st.url
  out.push([`${k}.style`, encodeValue(styleValue)])
  if (st.kind !== 'generic' && t.kind !== 'none') {
    if (s.replace.mode === 'none') out.push([`${k}.replace`, 'none'])
    else if (s.replace.mode === 'source') out.push([`${k}.replace`, encodeValue(s.replace.sourceId)])
  }
  if (s.label) out.push([`${k}.label`, encodeValue(s.label)])
}

/**
 * Builds the hash. Without `config`, only the view is written (normal browsing); the config is
 * added after Apply. Local files only appear as `file:<name>` hints.
 */
export function toHash(view: ViewState | undefined, config?: CompareConfig, lang?: string): string {
  const out: [string, string][] = []
  if (view) out.push(['map', formatMapValue(view)])
  if (config) {
    out.push(['mode', config.mode])
    sideParams(config.a, 'a', out)
    sideParams(config.b, 'b', out)
    if (config.diff.enabled) out.push(['diff', config.diff.direction])
    if (config.diff.polygons) out.push(['diff.polygons', '1'])
    if (config.hiddenSourceLayers.length)
      out.push(['hide', encodeValue(config.hiddenSourceLayers.map((s) => encodeURIComponent(s)).join(','))])
  }
  if (lang) out.push(['lang', lang])
  return '#' + out.map(([k, v]) => `${k}=${v}`).join('&')
}

/** True if any side uses a local file (Share must then warn, §8). */
export function filesIn(config: CompareConfig): string[] {
  const names: string[] = []
  for (const s of [config.a, config.b]) {
    if (s.tiles.kind === 'file') names.push(s.tiles.file.name)
    if (s.style.kind === 'file') names.push(s.style.file.name)
  }
  return names
}

export { defaultConfig }
