/**
 * Diff mode (legacy `ensureDiffLayers`, `fingerprint`, `recomputeDiff`, `setDiffEnabled`,
 * design §7.3). WYSIWYG: compares the *rendered* features of the current view. `computeDiff` is
 * pure (unit-tested); the map part draws the highlight in a geojson source per map.
 */
import type { GeoJSONSource, Map as MlMap, MapGeoJSONFeature } from 'maplibre-gl'
import type { Feature, FeatureCollection, Geometry, Position } from 'geojson'
import type { DiffDirection } from '../config/types'

export const DIFF_SOURCE_ID = 'diff-highlight'
export const DIFF_CAP = 20000
export const DEFAULT_ID_FIELDS = ['osm_id', 'id']
export const DEFAULT_KEY_FIELDS = ['name', 'class']
export const DIFF_COLORS = { 'b-only': '#ff00aa', 'a-only': '#00b3ff' } as const

/** The subset of a rendered feature that the diff needs (plain data, for unit tests). */
export interface DiffFeature {
  sourceLayer?: string
  properties?: Record<string, unknown> | null
  geometry?: Geometry | null
  id?: string | number
  layerType?: string
}

const POINT_OR_LINE = new Set(['Point', 'MultiPoint', 'LineString', 'MultiLineString'])
const POLYGONS = new Set(['Polygon', 'MultiPolygon'])

function firstPosition(g: Geometry | null | undefined): Position | undefined {
  if (!g || g.type === 'GeometryCollection') return undefined
  let c: unknown = g.coordinates
  while (Array.isArray(c) && Array.isArray(c[0])) c = c[0]
  return Array.isArray(c) ? (c as Position) : undefined
}

/**
 * Matching key. 1. `id:<sourceLayer>:<value>` with the first non-empty `idFields` property, then
 * the tile feature id. 2. Otherwise `k:<sourceLayer>:<keyFields…>:<first coordinate at 1e-5°>`.
 */
export function fingerprint(
  f: DiffFeature,
  idFields: string[] = DEFAULT_ID_FIELDS,
  keyFields: string[] = DEFAULT_KEY_FIELDS,
): string {
  const p = f.properties || {}
  for (const field of idFields) {
    const v = p[field]
    if (v !== undefined && v !== null && v !== '') return `id:${f.sourceLayer}:${String(v)}`
  }
  if (f.id !== undefined && f.id !== null && f.id !== '') return `id:${f.sourceLayer}:${f.id}`
  const coord = firstPosition(f.geometry)
  const rounded = coord ? coord.map((n) => Math.round(n * 1e5) / 1e5) : coord
  return `k:${f.sourceLayer}:${keyFields.map((k) => String(p[k] ?? '')).join(':')}:${JSON.stringify(rounded)}`
}

export interface DiffOptions {
  direction: DiffDirection
  polygons: boolean
  idFields?: string[]
  keyFields?: string[]
  cap?: number
}

export interface DiffResult {
  /** features of B whose key is not in A (one per key) */
  bOnly: DiffFeature[]
  /** features of A whose key is not in B (one per key) */
  aOnly: DiffFeature[]
  /** set when a side has more features than the cap: the diff was skipped */
  tooMany?: number
}

function relevant(f: DiffFeature): boolean {
  return f.layerType !== 'background' && !!f.sourceLayer
}

function onlyIn(side: DiffFeature[], other: DiffFeature[], opts: DiffOptions): DiffFeature[] {
  const idFields = opts.idFields?.length ? opts.idFields : DEFAULT_ID_FIELDS
  const keyFields = opts.keyFields ?? DEFAULT_KEY_FIELDS
  const otherKeys = new Set(other.map((f) => fingerprint(f, idFields, keyFields)))
  const seen = new Set<string>()
  const out: DiffFeature[] = []
  for (const f of side) {
    const type = f.geometry?.type
    if (!type || !(POINT_OR_LINE.has(type) || (opts.polygons && POLYGONS.has(type)))) continue
    const key = fingerprint(f, idFields, keyFields)
    if (otherKeys.has(key) || seen.has(key)) continue
    seen.add(key)
    out.push(f)
  }
  return out
}

/** Pure diff between the rendered features of A and B. */
export function computeDiff(a: DiffFeature[], b: DiffFeature[], opts: DiffOptions): DiffResult {
  const fa = a.filter(relevant)
  const fb = b.filter(relevant)
  const cap = opts.cap ?? DIFF_CAP
  if (fa.length > cap || fb.length > cap) return { aOnly: [], bOnly: [], tooMany: Math.max(fa.length, fb.length) }
  return {
    bOnly: opts.direction === 'a-only' ? [] : onlyIn(fb, fa, opts),
    aOnly: opts.direction === 'b-only' ? [] : onlyIn(fa, fb, opts),
  }
}

/** Highlight geometries: Multi* split (legacy), polygons drawn as their outline. */
export function highlightCollection(features: DiffFeature[]): FeatureCollection {
  const out: Feature[] = []
  const push = (geometry: Geometry) => out.push({ type: 'Feature', geometry, properties: {} })
  for (const f of features) {
    const g = f.geometry
    if (!g) continue
    switch (g.type) {
      case 'Point':
      case 'LineString':
        push(g)
        break
      case 'MultiPoint':
        g.coordinates.forEach((c) => push({ type: 'Point', coordinates: c }))
        break
      case 'MultiLineString':
        g.coordinates.forEach((c) => push({ type: 'LineString', coordinates: c }))
        break
      case 'Polygon':
        g.coordinates.forEach((ring) => push({ type: 'LineString', coordinates: ring }))
        break
      case 'MultiPolygon':
        g.coordinates.forEach((p) => p.forEach((ring) => push({ type: 'LineString', coordinates: ring })))
        break
    }
  }
  return { type: 'FeatureCollection', features: out }
}

export function toDiffFeature(f: MapGeoJSONFeature): DiffFeature {
  return {
    sourceLayer: f.sourceLayer,
    properties: f.properties,
    geometry: f.geometry,
    id: f.id,
    layerType: f.layer?.type,
  }
}

/** Adds the highlight source and layers to a map if missing (re-added after every setStyle). */
export function ensureDiffLayers(map: MlMap, kind: 'a-only' | 'b-only'): void {
  if (map.getSource(DIFF_SOURCE_ID)) return
  const color = DIFF_COLORS[kind]
  map.addSource(DIFF_SOURCE_ID, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
  map.addLayer({
    id: 'diff-highlight-line',
    type: 'line',
    source: DIFF_SOURCE_ID,
    filter: ['==', ['geometry-type'], 'LineString'],
    paint: {
      'line-color': color,
      'line-width': 5,
      'line-opacity': 0.75,
      ...(kind === 'a-only' ? { 'line-dasharray': [1.5, 1] } : {}),
    },
  })
  map.addLayer({
    id: 'diff-highlight-point',
    type: 'circle',
    source: DIFF_SOURCE_ID,
    filter: ['==', ['geometry-type'], 'Point'],
    paint: {
      'circle-radius': kind === 'a-only' ? 11 : 9,
      'circle-color': 'rgba(0,0,0,0)',
      'circle-stroke-color': color,
      'circle-stroke-width': kind === 'a-only' ? 2 : 4,
    },
  })
}

export function setHighlight(map: MlMap, kind: 'a-only' | 'b-only', features: DiffFeature[]): void {
  if (!map.isStyleLoaded() && !map.getSource(DIFF_SOURCE_ID)) return
  ensureDiffLayers(map, kind)
  ;(map.getSource(DIFF_SOURCE_ID) as GeoJSONSource).setData(highlightCollection(features))
}

export function clearHighlight(map: MlMap): void {
  const src = map.getSource(DIFF_SOURCE_ID) as GeoJSONSource | undefined
  src?.setData({ type: 'FeatureCollection', features: [] })
}

/** Rendered features of a map, minus background and the diff's own layers. */
export function renderedFeatures(map: MlMap): DiffFeature[] {
  return map
    .queryRenderedFeatures()
    .filter((f) => f.source !== DIFF_SOURCE_ID)
    .map(toDiffFeature)
}
