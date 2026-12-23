/**
 * parseCompareConfig: the only place that turns untrusted input (URL hash, IndexedDB data from
 * an older version, imported JSON) into a CompareConfig (design §4). It checks types, drops
 * unknown fields, caps strings and only allows http(s): and pmtiles: URLs.
 */
import type {
  CompareConfig,
  CompareMode,
  DiffConfig,
  DiffDirection,
  GenericStyleOptions,
  LocalFileRef,
  SideConfig,
  SourceReplacement,
  StyleConfig,
  TileSourceConfig,
  ViewState,
} from './types'

export const MAX_STRING = 2048
const MODES: CompareMode[] = ['swipe', 'side-by-side', 'blink']
const DIRECTIONS: DiffDirection[] = ['b-only', 'a-only', 'both']
const ALLOWED_SCHEMES = new Set(['http:', 'https:', 'pmtiles:'])

export class ConfigError extends Error {
  override name = 'ConfigError'
}

export const DEFAULT_GENERIC_OPTIONS: GenericStyleOptions = { labels: true, labelField: 'name', background: '#f7f6f1' }

export function defaultSide(): SideConfig {
  return { tiles: { kind: 'none' }, style: { kind: 'generic' }, replace: { mode: 'auto' } }
}

export function defaultConfig(): CompareConfig {
  return {
    v: 1,
    a: defaultSide(),
    b: defaultSide(),
    mode: 'swipe',
    diff: { enabled: false, direction: 'b-only', polygons: false },
    hiddenSourceLayers: [],
  }
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

function str(v: unknown, what: string, max = MAX_STRING): string {
  if (typeof v !== 'string') throw new ConfigError(`${what}: expected a string`)
  if (v.length > max) throw new ConfigError(`${what}: longer than ${max} characters`)
  return v
}

function num(v: unknown, what: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new ConfigError(`${what}: expected a number`)
  return v
}

/**
 * Validates a URL typed or shared by a user and returns it absolute. Relative URLs are resolved
 * against `base` (the page URL). Only http(s): and pmtiles: are accepted.
 */
export function checkUrl(v: unknown, what: string, base: string): string {
  const s = str(v, what).trim()
  let u: URL
  try {
    u = new URL(s, base)
  } catch {
    throw new ConfigError(`${what}: not a valid URL`)
  }
  if (!ALLOWED_SCHEMES.has(u.protocol)) throw new ConfigError(`${what}: scheme ${u.protocol} not allowed`)
  // keep `{z}/{x}/{y}` readable: URL() percent-encodes braces in the path
  return u.protocol === 'pmtiles:' ? s : u.href.replace(/%7B/gi, '{').replace(/%7D/gi, '}')
}

function fileRef(v: unknown, what: string): LocalFileRef {
  if (!isObj(v)) throw new ConfigError(`${what}: expected an object`)
  const ref: LocalFileRef = {
    name: str(v.name, `${what}.name`, 512),
    size: v.size === undefined ? 0 : num(v.size, `${what}.size`),
    lastModified: v.lastModified === undefined ? 0 : num(v.lastModified, `${what}.lastModified`),
  }
  if (v.handleKey !== undefined) ref.handleKey = str(v.handleKey, `${what}.handleKey`, 128)
  if (v.contentKey !== undefined) ref.contentKey = str(v.contentKey, `${what}.contentKey`, 128)
  return ref
}

function tiles(v: unknown, what: string, base: string): TileSourceConfig {
  if (!isObj(v)) throw new ConfigError(`${what}: expected an object`)
  switch (v.kind) {
    case 'none':
      return { kind: 'none' }
    case 'url': {
      const t: TileSourceConfig = { kind: 'url', url: checkUrl(v.url, `${what}.url`, base) }
      if (v.format !== undefined) {
        if (v.format !== 'pmtiles' && v.format !== 'tilejson' && v.format !== 'xyz')
          throw new ConfigError(`${what}.format: unknown format`)
        t.format = v.format
      }
      if (v.encoding !== undefined) {
        if (v.encoding !== 'mvt' && v.encoding !== 'mlt') throw new ConfigError(`${what}.encoding: unknown encoding`)
        t.encoding = v.encoding
      }
      return t
    }
    case 'file':
      return { kind: 'file', file: fileRef(v.file, `${what}.file`) }
    default:
      throw new ConfigError(`${what}.kind: unknown tile source kind`)
  }
}

function genericOptions(v: unknown, what: string): GenericStyleOptions {
  if (!isObj(v)) throw new ConfigError(`${what}: expected an object`)
  return {
    labels: v.labels === undefined ? DEFAULT_GENERIC_OPTIONS.labels : v.labels === true,
    labelField: v.labelField === undefined ? DEFAULT_GENERIC_OPTIONS.labelField : str(v.labelField, what, 128),
    background: v.background === undefined ? DEFAULT_GENERIC_OPTIONS.background : str(v.background, what, 64),
  }
}

function style(v: unknown, what: string, base: string): StyleConfig {
  if (!isObj(v)) throw new ConfigError(`${what}: expected an object`)
  switch (v.kind) {
    case 'generic':
      return v.options === undefined
        ? { kind: 'generic' }
        : { kind: 'generic', options: genericOptions(v.options, `${what}.options`) }
    case 'url':
      return { kind: 'url', url: checkUrl(v.url, `${what}.url`, base) }
    case 'file':
      return { kind: 'file', file: fileRef(v.file, `${what}.file`) }
    case 'example': {
      const id = str(v.id, `${what}.id`, 128)
      if (!/^[\w-]+$/.test(id)) throw new ConfigError(`${what}.id: invalid example id`)
      return { kind: 'example', id }
    }
    default:
      throw new ConfigError(`${what}.kind: unknown style kind`)
  }
}

function replace(v: unknown, what: string): SourceReplacement {
  if (v === undefined) return { mode: 'auto' }
  if (!isObj(v)) throw new ConfigError(`${what}: expected an object`)
  if (v.mode === 'auto' || v.mode === 'none') return { mode: v.mode }
  if (v.mode === 'source') return { mode: 'source', sourceId: str(v.sourceId, `${what}.sourceId`, 256) }
  throw new ConfigError(`${what}.mode: unknown mode`)
}

function side(v: unknown, what: string, base: string): SideConfig {
  if (!isObj(v)) throw new ConfigError(`${what}: expected an object`)
  const s: SideConfig = {
    tiles: v.tiles === undefined ? { kind: 'none' } : tiles(v.tiles, `${what}.tiles`, base),
    style: v.style === undefined ? { kind: 'generic' } : style(v.style, `${what}.style`, base),
    replace: replace(v.replace, `${what}.replace`),
  }
  if (s.tiles.kind === 'none') s.replace = { mode: 'none' }
  if (v.label !== undefined && v.label !== '') s.label = str(v.label, `${what}.label`, 256)
  return s
}

function view(v: unknown): ViewState | undefined {
  if (!isObj(v)) return undefined
  try {
    const out: ViewState = {
      zoom: Math.min(24, Math.max(0, num(v.zoom, 'view.zoom'))),
      lat: Math.min(90, Math.max(-90, num(v.lat, 'view.lat'))),
      lng: Math.min(180, Math.max(-180, num(v.lng, 'view.lng'))),
    }
    if (typeof v.bearing === 'number' && Number.isFinite(v.bearing)) out.bearing = v.bearing
    if (typeof v.pitch === 'number' && Number.isFinite(v.pitch)) out.pitch = v.pitch
    return out
  } catch {
    return undefined
  }
}

function diff(v: unknown): DiffConfig {
  const d: DiffConfig = { enabled: false, direction: 'b-only', polygons: false }
  if (!isObj(v)) return d
  d.enabled = v.enabled === true
  if (DIRECTIONS.includes(v.direction as DiffDirection)) d.direction = v.direction as DiffDirection
  d.polygons = v.polygons === true
  if (Array.isArray(v.idFields)) {
    d.idFields = v.idFields.slice(0, 10).map((f, i) => str(f, `diff.idFields[${i}]`, 128))
  }
  return d
}

/** Turns untrusted input into a CompareConfig, or returns the first validation error. */
export function parseCompareConfig(
  input: unknown,
  base: string = globalThis.location?.href ?? 'http://localhost/',
): CompareConfig | ConfigError {
  try {
    if (!isObj(input)) throw new ConfigError('config: expected an object')
    if (input.v !== undefined && input.v !== 1) throw new ConfigError(`config: unsupported version ${String(input.v)}`)
    const cfg: CompareConfig = {
      v: 1,
      a: side(input.a ?? {}, 'a', base),
      b: side(input.b ?? {}, 'b', base),
      mode: MODES.includes(input.mode as CompareMode) ? (input.mode as CompareMode) : 'swipe',
      diff: diff(input.diff),
      hiddenSourceLayers: Array.isArray(input.hiddenSourceLayers)
        ? input.hiddenSourceLayers.slice(0, 500).map((s, i) => str(s, `hiddenSourceLayers[${i}]`, 256))
        : [],
    }
    const vs = view(input.view)
    if (vs) cfg.view = vs
    return cfg
  } catch (e) {
    return e instanceof ConfigError ? e : new ConfigError(String(e))
  }
}
