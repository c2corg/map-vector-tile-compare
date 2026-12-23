/**
 * Tile source resolution (design §6.1): detects the URL format and builds the MapLibre source
 * spec plus what we know about the tiles (layers, zooms, bounds, encoding).
 */
import type { VectorSourceSpecification } from 'maplibre-gl'
import type { SideId, TileEncoding, TileSourceConfig, TileUrlFormat, ViewState } from '../config/types'
import { fetchChecked, UserError } from './errors'
import { openPmtiles } from './pmtiles'
import { loadVectorLayers, type VectorLayersResult } from './vector-layers'
import { resolveRelative, sanitizeAttribution } from '../style/prepare'

export interface TileSourceInfo {
  sourceSpec: VectorSourceSpecification
  vectorLayers: VectorLayersResult
  encoding: TileEncoding
  format: TileUrlFormat
  bounds?: [number, number, number, number]
  minzoom: number
  maxzoom: number
  /** chip label: file name or URL basename */
  label: string
  attribution?: string
}

export interface ResolveContext {
  side: SideId
  /** the File behind a `file` config (held in memory by the app) */
  file?: File
  /** current view, used by the tile probe */
  view?: ViewState
}

/** Detects the format of a tile URL: pmtiles (suffix or prefix), xyz template, else TileJSON. */
export function detectTileUrlFormat(url: string): TileUrlFormat {
  if (/^pmtiles:\/\//i.test(url)) return 'pmtiles'
  const path = url.split(/[?#]/)[0] ?? ''
  if (/\.pmtiles$/i.test(path)) return 'pmtiles'
  if (/\{z\}/.test(url) && /\{x\}/.test(url) && /\{y\}/.test(url)) return 'xyz'
  return 'tilejson'
}

export function basename(url: string): string {
  const path = url.replace(/^pmtiles:\/\//, '').split(/[?#]/)[0] ?? url
  const parts = path.split('/').filter((p) => p && !/^\{[zxy]\}/.test(p))
  return decodeURIComponent(parts.pop() ?? url)
}

/** A short description for the drawer: "PMTiles · MVT · z0–14". */
export function describeTiles(info: TileSourceInfo): string {
  const fmt = { pmtiles: 'PMTiles', tilejson: 'TileJSON', xyz: 'XYZ' }[info.format]
  return `${fmt} · ${info.encoding.toUpperCase()} · z${info.minzoom}–${info.maxzoom}`
}

function validBounds(b: number[]): [number, number, number, number] | undefined {
  const [w, s, e, n] = b
  if ([w, s, e, n].some((v) => typeof v !== 'number' || !Number.isFinite(v))) return undefined
  if (w! >= e! || s! >= n!) return undefined
  return [w!, s!, e!, n!]
}

async function resolvePmtiles(
  input: { url: string } | { file: File; side: SideId },
  label: string,
): Promise<TileSourceInfo> {
  const opened = await openPmtiles(input)
  const { header, metadata } = opened
  const sourceSpec: VectorSourceSpecification = { type: 'vector', url: opened.sourceUrl }
  if (opened.encoding === 'mlt') sourceSpec.encoding = 'mlt'
  const attribution = typeof metadata.attribution === 'string' ? metadata.attribution : undefined
  if (attribution) sourceSpec.attribution = attribution
  const info: TileSourceInfo = {
    sourceSpec,
    vectorLayers: await loadVectorLayers({ metadata }),
    encoding: opened.encoding,
    format: 'pmtiles',
    minzoom: header.minZoom,
    maxzoom: header.maxZoom,
    label,
  }
  const b = validBounds([header.minLon, header.minLat, header.maxLon, header.maxLat])
  if (b) info.bounds = b
  if (attribution) info.attribution = attribution
  return info
}

/** Resolves a side's tiles. Returns undefined for `none` (the style keeps its own sources). */
export async function resolveTiles(cfg: TileSourceConfig, ctx: ResolveContext): Promise<TileSourceInfo | undefined> {
  if (cfg.kind === 'none') return undefined
  if (cfg.kind === 'file') {
    if (!ctx.file) throw new UserError('err.fileNeeded', { side: ctx.side, name: cfg.file.name })
    return resolvePmtiles({ file: ctx.file, side: ctx.side }, ctx.file.name)
  }
  const format = cfg.format ?? detectTileUrlFormat(cfg.url)
  if (format === 'pmtiles') return resolvePmtiles({ url: cfg.url }, basename(cfg.url))
  if (format === 'xyz') return resolveXyz(cfg.url, cfg.encoding, ctx)
  return resolveTileJson(cfg.url, cfg.encoding, ctx)
}

/** Default zoom range of an XYZ template without metadata (OpenMapTiles-like schemas stop at 14). */
export const XYZ_DEFAULT_MAXZOOM = 14

export function encodingFromUrl(url: string): TileEncoding {
  return /\.mlt(\?|$|#)/i.test(url) ? 'mlt' : 'mvt'
}

async function probeLater(opts: import('./probe').ProbeOptions) {
  const { probeTile } = await import('./probe')
  return probeTile(opts)
}

async function resolveXyz(url: string, enc: TileEncoding | undefined, ctx: ResolveContext): Promise<TileSourceInfo> {
  const encoding = enc ?? encodingFromUrl(url)
  const sourceSpec: VectorSourceSpecification = {
    type: 'vector',
    tiles: [url],
    minzoom: 0,
    maxzoom: XYZ_DEFAULT_MAXZOOM,
  }
  if (encoding === 'mlt') sourceSpec.encoding = 'mlt'
  const view = ctx.view ?? { zoom: 12, lat: 0, lng: 0 }
  // the probe throws on network/CORS problems: the tiles would fail the same way
  const probed = await probeLater({ template: url, encoding, view, minzoom: 0, maxzoom: XYZ_DEFAULT_MAXZOOM })
  return {
    sourceSpec,
    vectorLayers: await loadVectorLayers({ probe: async () => probed }),
    encoding,
    format: 'xyz',
    minzoom: 0,
    maxzoom: XYZ_DEFAULT_MAXZOOM,
    label: basename(url),
  }
}

interface TileJson {
  tiles?: unknown
  minzoom?: unknown
  maxzoom?: unknown
  bounds?: unknown
  attribution?: unknown
  scheme?: unknown
  encoding?: unknown
  vector_layers?: unknown
  name?: unknown
}

/**
 * TileJSON: fetched by us (not by MapLibre) so that relative `tiles` resolve against the
 * TileJSON URL and the layers are known; the source spec is inlined.
 */
async function resolveTileJson(
  url: string,
  enc: TileEncoding | undefined,
  ctx: ResolveContext,
): Promise<TileSourceInfo> {
  const res = await fetchChecked(url)
  let tj: TileJson
  try {
    tj = (await res.json()) as TileJson
  } catch {
    throw new UserError('err.notTileJson')
  }
  if (!tj || !Array.isArray(tj.tiles) || !tj.tiles.length || !tj.tiles.every((t) => typeof t === 'string'))
    throw new UserError('err.notTileJson')
  const base = res.url || url
  const tiles = (tj.tiles as string[]).map((t) => resolveRelative(t, base))
  const minzoom = typeof tj.minzoom === 'number' ? tj.minzoom : 0
  const maxzoom = typeof tj.maxzoom === 'number' ? tj.maxzoom : 22
  const encoding = enc ?? (tj.encoding === 'mlt' ? 'mlt' : encodingFromUrl(tiles[0]!))
  const scheme = tj.scheme === 'tms' ? 'tms' : undefined
  const sourceSpec: VectorSourceSpecification = { type: 'vector', tiles, minzoom, maxzoom }
  if (scheme) sourceSpec.scheme = scheme
  if (encoding === 'mlt') sourceSpec.encoding = 'mlt'
  const bounds = Array.isArray(tj.bounds) ? validBounds(tj.bounds as number[]) : undefined
  if (bounds) sourceSpec.bounds = bounds
  const attribution = typeof tj.attribution === 'string' ? sanitizeAttribution(tj.attribution) : undefined
  if (attribution) sourceSpec.attribution = attribution
  const view = ctx.view ?? { zoom: 12, lat: 0, lng: 0 }
  const info: TileSourceInfo = {
    sourceSpec,
    vectorLayers: await loadVectorLayers({
      tilejson: tj,
      probe: () => probeLater({ template: tiles[0]!, encoding, view, minzoom, maxzoom, scheme }),
    }),
    encoding,
    format: 'tilejson',
    minzoom,
    maxzoom,
    label: typeof tj.name === 'string' && tj.name ? tj.name.slice(0, 80) : basename(url),
  }
  if (bounds) info.bounds = bounds
  if (attribution) info.attribution = attribution
  return info
}
