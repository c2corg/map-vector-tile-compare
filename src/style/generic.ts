/**
 * Generic "debug" style (legacy `buildGenericStyle`, unchanged except its signature): one
 * fill/line/circle layer per source-layer (filtered by geometry-type, since a layer cannot mix
 * types), coloured by a hash of the layer name, plus labels on `name` (configurable) when that
 * field exists in the metadata, for points and lines (not polygons: too noisy).
 */
import type {
  ExpressionSpecification,
  LayerSpecification,
  StyleSpecification,
  VectorSourceSpecification,
} from 'maplibre-gl'
import type { GenericStyleOptions } from '../config/types'
import { DEFAULT_GENERIC_OPTIONS } from '../config/parse'
import type { VectorLayer } from '../sources/vector-layers'

/** Glyphs used by the generic style and as the fallback for unresolvable relative glyphs (Q6). */
export const FALLBACK_GLYPHS = 'https://orangemug.github.io/font-glyphs/glyphs/{fontstack}/{range}.pbf'
export const GENERIC_SOURCE_ID = 'planet'

/** Stable colour per layer name (string hash -> HSL hue). */
export function hashColor(str: string): { base: string; dark: string } {
  let h = 0
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0
  const hue = h % 360
  return { base: `hsl(${hue} 70% 45%)`, dark: `hsl(${hue} 75% 28%)` }
}

export const isPoint: ExpressionSpecification = ['match', ['geometry-type'], ['Point', 'MultiPoint'], true, false]
export const isLine: ExpressionSpecification = [
  'match',
  ['geometry-type'],
  ['LineString', 'MultiLineString'],
  true,
  false,
]
export const isPolygon: ExpressionSpecification = ['match', ['geometry-type'], ['Polygon', 'MultiPolygon'], true, false]

/**
 * Source-layers made of large areas that cover most of the map (OpenMapTiles and Shortbread
 * names). Their fills are drawn faintly and below every other layer, so they don't hide the
 * features being compared.
 */
export const AREA_LAYERS = new Set(['landcover', 'landuse', 'park', 'land', 'sites'])

export function buildGenericStyle(
  vectorLayers: VectorLayer[],
  sourceSpec: VectorSourceSpecification,
  options: Partial<GenericStyleOptions> = {},
): StyleSpecification {
  const opts = { ...DEFAULT_GENERIC_OPTIONS, ...options }
  const field = opts.labelField
  const layers: LayerSpecification[] = [
    { id: 'background', type: 'background', paint: { 'background-color': opts.background } },
  ]
  const areaFills: LayerSpecification[] = []
  for (const vl of vectorLayers) {
    const { base, dark } = hashColor(vl.id)
    const hasName = opts.labels && !!(vl.fields && vl.fields[field])
    const fill: LayerSpecification = {
      id: `${vl.id}--fill`,
      type: 'fill',
      source: GENERIC_SOURCE_ID,
      'source-layer': vl.id,
      filter: isPolygon,
      paint: AREA_LAYERS.has(vl.id)
        ? { 'fill-color': base, 'fill-opacity': 0.06, 'fill-outline-color': 'rgba(0,0,0,0)' }
        : { 'fill-color': base, 'fill-opacity': 0.35, 'fill-outline-color': dark },
    }
    if (AREA_LAYERS.has(vl.id)) areaFills.push(fill)
    else layers.push(fill)
    layers.push(
      {
        id: `${vl.id}--line`,
        type: 'line',
        source: GENERIC_SOURCE_ID,
        'source-layer': vl.id,
        filter: isLine,
        paint: { 'line-color': dark, 'line-width': 1.3, 'line-opacity': 0.9 },
      },
      {
        id: `${vl.id}--circle`,
        type: 'circle',
        source: GENERIC_SOURCE_ID,
        'source-layer': vl.id,
        filter: isPoint,
        paint: { 'circle-color': base, 'circle-radius': 3.2, 'circle-stroke-color': '#fff', 'circle-stroke-width': 1 },
      },
    )
    if (hasName) {
      layers.push(
        {
          id: `${vl.id}--label-point`,
          type: 'symbol',
          source: GENERIC_SOURCE_ID,
          'source-layer': vl.id,
          filter: ['all', isPoint, ['has', field]],
          layout: {
            'text-field': ['get', field],
            'text-font': ['Open Sans Regular'],
            'text-size': 10,
            'text-anchor': 'top',
            'text-offset': [0, 0.6],
            'text-optional': true,
          },
          paint: { 'text-color': dark, 'text-halo-color': '#fff', 'text-halo-width': 1.2 },
        },
        {
          id: `${vl.id}--label-line`,
          type: 'symbol',
          source: GENERIC_SOURCE_ID,
          'source-layer': vl.id,
          filter: ['all', isLine, ['has', field]],
          layout: {
            'symbol-placement': 'line',
            'text-field': ['get', field],
            'text-font': ['Open Sans Regular'],
            'text-size': 10,
            'text-optional': true,
          },
          paint: { 'text-color': dark, 'text-halo-color': '#fff', 'text-halo-width': 1.2 },
        },
      )
    }
  }
  layers.splice(1, 0, ...areaFills)
  return {
    version: 8,
    glyphs: FALLBACK_GLYPHS,
    sources: { [GENERIC_SOURCE_ID]: { ...sourceSpec } },
    layers,
  }
}
