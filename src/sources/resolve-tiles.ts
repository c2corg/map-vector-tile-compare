/**
 * Tile source resolution (design §6.1): detects the URL format and builds the MapLibre source
 * spec plus what we know about the tiles (layers, zooms, bounds, encoding).
 */
import type { VectorSourceSpecification } from 'maplibre-gl'
import type { SideId, TileEncoding, TileSourceConfig, TileUrlFormat, ViewState } from '../config/types'
import { UserError } from './errors'
import { openPmtiles } from './pmtiles'
import { loadVectorLayers, type VectorLayersResult } from './vector-layers'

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
  throw new UserError('err.notTileJson')
}
