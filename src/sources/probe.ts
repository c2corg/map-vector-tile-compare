/**
 * Tile probe (design §6.3): when a source has no `vector_layers` (XYZ template, TileJSON without
 * them), fetch ONE tile around the current centre and list its layers, field names (first 50
 * features per layer) and geometry types. MVT via @mapbox/vector-tile + pbf, MLT via
 * @maplibre/mlt (the decoder MapLibre itself uses). Loaded lazily (dynamic import).
 */
import { VectorTile } from '@mapbox/vector-tile'
import { decodeTile, GEOMETRY_TYPE } from '@maplibre/mlt'
import { PbfReader } from 'pbf'
import type { TileEncoding } from '../config/types'
import { tileAt } from '../map/tiles'
import { fetchChecked, UserError } from './errors'
import type { VectorLayer, VectorLayersResult } from './vector-layers'

const SAMPLE = 50
const MVT_TYPES = ['Unknown', 'Point', 'LineString', 'Polygon']
const MLT_TYPES: Record<number, string> = {
  [GEOMETRY_TYPE.POINT]: 'Point',
  [GEOMETRY_TYPE.MULTIPOINT]: 'Point',
  [GEOMETRY_TYPE.LINESTRING]: 'LineString',
  [GEOMETRY_TYPE.MULTILINESTRING]: 'LineString',
  [GEOMETRY_TYPE.POLYGON]: 'Polygon',
  [GEOMETRY_TYPE.MULTIPOLYGON]: 'Polygon',
}

function fieldType(v: unknown): string {
  return typeof v === 'number' || typeof v === 'bigint' ? 'Number' : typeof v === 'boolean' ? 'Boolean' : 'String'
}

/** Layers of an MVT tile. */
export function layersFromMvt(bytes: Uint8Array): VectorLayer[] {
  const tile = new VectorTile(new PbfReader(bytes))
  return Object.values(tile.layers).map((layer) => {
    const fields: Record<string, string> = {}
    const geometry = new Set<string>()
    for (let i = 0; i < Math.min(layer.length, SAMPLE); i++) {
      const f = layer.feature(i)
      geometry.add(MVT_TYPES[f.type] ?? 'Unknown')
      for (const [k, v] of Object.entries(f.properties)) fields[k] ??= fieldType(v)
    }
    return { id: layer.name, fields, geometry: [...geometry] }
  })
}

/** Layers of an MLT tile. */
export function layersFromMlt(bytes: Uint8Array): VectorLayer[] {
  return decodeTile(bytes).map((table) => {
    const fields: Record<string, string> = {}
    const geometry = new Set<string>()
    const n = Math.min(table.numFeatures, SAMPLE)
    for (let i = 0; i < n; i++) {
      const f = table.getFeature(i)
      geometry.add(MLT_TYPES[f.geometry.type] ?? 'Unknown')
      for (const [k, v] of Object.entries(f.properties)) if (v !== null && v !== undefined) fields[k] ??= fieldType(v)
    }
    return { id: table.name, fields, geometry: [...geometry] }
  })
}

async function gunzipIfNeeded(bytes: Uint8Array): Promise<Uint8Array> {
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes
  const stream = new Response(bytes.slice().buffer).body!.pipeThrough(new DecompressionStream('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

export function fillTemplate(template: string, z: number, x: number, y: number): string {
  return template
    .replace(/\{z\}/g, String(z))
    .replace(/\{x\}/g, String(x))
    .replace(/\{y\}/g, String(y))
    .replace(/\{-y\}/g, String(2 ** z - 1 - y))
}

export interface ProbeOptions {
  template: string
  encoding: TileEncoding
  view: { zoom: number; lat: number; lng: number }
  minzoom: number
  maxzoom: number
  scheme?: 'xyz' | 'tms'
}

/**
 * Probes one tile. Network/CORS/mixed-content problems throw (the tiles would fail too); an
 * empty or missing tile returns undefined (the caller falls back and says so).
 */
export async function probeTile(opts: ProbeOptions): Promise<VectorLayersResult | undefined> {
  const z = Math.min(opts.maxzoom, Math.max(opts.minzoom, Math.round(opts.view.zoom)))
  const [, x, y] = tileAt(opts.view.lng, opts.view.lat, z)
  const ty = opts.scheme === 'tms' ? 2 ** z - 1 - y : y
  let res: Response
  try {
    res = await fetchChecked(fillTemplate(opts.template, z, x, ty))
  } catch (e) {
    if (e instanceof UserError && e.key === 'err.http') return undefined
    throw e
  }
  if (res.status === 204) return undefined
  const bytes = await gunzipIfNeeded(new Uint8Array(await res.arrayBuffer()))
  if (!bytes.length) return undefined
  const layers = opts.encoding === 'mlt' ? layersFromMlt(bytes) : layersFromMvt(bytes)
  return layers.length ? { layers, origin: 'probe', probeZoom: z } : undefined
}
