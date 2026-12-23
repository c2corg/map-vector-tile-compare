/**
 * Generates the synthetic test/demo fixtures in public/fixtures/ (committed, < 100 KB total).
 *
 *   npm run fixtures      # = npx tsx tools/make-fixtures.ts
 *
 * Two tile sets of ~25 features in a 0.1° box near Chamonix (6.88, 45.93), z0–z12:
 *  - A: layers poi (points), transportation (lines), landcover (polygons)
 *  - B: A + 1 POI whose name is an XSS payload, − 1 line (osm_id 205), POI 103 with another
 *    `class` (same osm_id: not a diff, but visible in the A|B inspector), + layer `mountain`
 *    (1 peak).
 * So the expected diff is: B only = 2 features (POI 110 + peak 401), A only = 1 (line 205).
 *
 * Outputs: a.pmtiles, b.pmtiles, a-mlt.pmtiles (A encoded as MLT), xyz/{z}/{x}/{y}.pbf + tilejson.json (B tiles), and a few
 * styles exercising prepareStyle (relative glyphs, custom protocol, two vector sources,
 * properties newer than the pinned MapLibre).
 */
import fs from 'node:fs'
import path from 'node:path'
import { GeoJSONVT } from '@maplibre/geojson-vt'
import { fromGeojsonVt } from '@maplibre/vt-pbf'
import { encodeTile, type FeatureInput, type Layer as MltLayer } from '@maplibre/mlt'
import type { Feature, FeatureCollection, Geometry } from 'geojson'
import { writePmtiles, type WriterTile } from './pmtiles-writer.ts'

const OUT = path.join(import.meta.dirname, '..', 'public', 'fixtures')
export const BOX: [number, number, number, number] = [6.83, 45.88, 6.93, 45.98]
const MAX_ZOOM = 12

type Props = Record<string, string | number>
const f = (geometry: Geometry, properties: Props): Feature => ({ type: 'Feature', geometry, properties })
const pt = (lon: number, lat: number, p: Props) => f({ type: 'Point', coordinates: [lon, lat] }, p)
const line = (coords: [number, number][], p: Props) => f({ type: 'LineString', coordinates: coords }, p)
const poly = (lon: number, lat: number, d: number, p: Props) =>
  f(
    {
      type: 'Polygon',
      coordinates: [
        [
          [lon, lat],
          [lon + d, lat],
          [lon + d, lat + d * 0.7],
          [lon, lat + d * 0.7],
          [lon, lat],
        ],
      ],
    },
    p,
  )

export const XSS_NAME = '<img src=x onerror=alert(1)>'

const poiA: Feature[] = [
  pt(6.845, 45.965, { osm_id: 101, name: 'Refuge du Plan', class: 'alpine_hut' }),
  pt(6.86, 45.95, { osm_id: 102, name: 'Gare du Col', class: 'railway' }),
  pt(6.875, 45.94, { osm_id: 103, name: 'Chapelle des Bois', class: 'place_of_worship' }),
  pt(6.85, 45.93, { osm_id: 104, name: 'Lac Vert', class: 'water' }),
  pt(6.89, 45.925, { osm_id: 105, name: 'Belvédère', class: 'viewpoint' }),
  pt(6.9, 45.95, { osm_id: 106, name: 'Fontaine', class: 'drinking_water' }),
  pt(6.84, 45.9, { osm_id: 107, name: 'Parking du Bas', class: 'parking' }),
  pt(6.87, 45.895, { osm_id: 108, name: 'Abri', class: 'shelter' }),
  pt(6.915, 45.905, { osm_id: 109, name: 'Table d’orientation', class: 'viewpoint' }),
  pt(6.92, 45.97, { osm_id: 111, name: 'Source', class: 'spring' }),
  pt(6.835, 45.945, { osm_id: 112, class: 'bench' }),
  pt(6.88, 45.96, { osm_id: 113, name: 'Croix', class: 'cross' }),
]
const poiB: Feature[] = [
  ...poiA.map((p) => (p.properties?.osm_id === 103 ? { ...p, properties: { ...p.properties, class: 'chapel' } } : p)),
  // the only POI added in B; its name is an XSS payload to check the inspector escapes it
  pt(6.905, 45.935, { osm_id: 110, name: XSS_NAME, class: 'viewpoint' }),
]
const transportationA: Feature[] = [
  line(
    [
      [6.832, 45.932],
      [6.88, 45.93],
      [6.928, 45.928],
    ],
    { osm_id: 201, class: 'primary', name: 'Route du Val' },
  ),
  line(
    [
      [6.88, 45.882],
      [6.882, 45.93],
      [6.885, 45.978],
    ],
    { osm_id: 202, class: 'secondary', name: 'Route du Col' },
  ),
  line(
    [
      [6.845, 45.965],
      [6.86, 45.95],
      [6.875, 45.94],
    ],
    { osm_id: 203, class: 'path', name: 'Sentier du Plan' },
  ),
  line(
    [
      [6.89, 45.925],
      [6.9, 45.95],
      [6.92, 45.97],
    ],
    { osm_id: 204, class: 'path' },
  ),
  line(
    [
      [6.84, 45.9],
      [6.86, 45.905],
      [6.87, 45.895],
    ],
    { osm_id: 205, class: 'track', name: 'Piste des Prés' },
  ),
  line(
    [
      [6.9, 45.89],
      [6.915, 45.905],
    ],
    { osm_id: 206, class: 'track' },
  ),
  line(
    [
      [6.85, 45.93],
      [6.86, 45.92],
      [6.875, 45.915],
    ],
    { osm_id: 207, class: 'path', name: 'Tour du Lac' },
  ),
  line(
    [
      [6.835, 45.945],
      [6.85, 45.93],
    ],
    { osm_id: 208, class: 'service' },
  ),
]
const transportationB = transportationA.filter((l) => l.properties?.osm_id !== 205)
const landcover: Feature[] = [
  poly(6.835, 45.955, 0.02, { osm_id: 301, class: 'wood' }),
  poly(6.9, 45.955, 0.02, { osm_id: 302, class: 'grass' }),
  poly(6.86, 45.885, 0.025, { osm_id: 303, class: 'rock' }),
  poly(6.905, 45.91, 0.015, { osm_id: 304, class: 'ice', name: 'Glacier du Test' }),
  poly(6.84, 45.91, 0.012, { osm_id: 305, class: 'farmland' }),
]
const mountainB: Feature[] = [pt(6.865, 45.97, { osm_id: 401, name: 'Aiguille du Test', class: 'peak', ele: 3105 })]

type LayerSet = Record<string, Feature[]>
const SET_A: LayerSet = { poi: poiA, transportation: transportationA, landcover }
const SET_B: LayerSet = { poi: poiB, transportation: transportationB, landcover, mountain: mountainB }

function lon2tile(lon: number, z: number): number {
  return Math.floor(((lon + 180) / 360) * 2 ** z)
}
function lat2tile(lat: number, z: number): number {
  const r = (lat * Math.PI) / 180
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z)
}

function fieldsOf(features: Feature[]): Record<string, string> {
  const fields: Record<string, string> = {}
  for (const feat of features) {
    for (const [k, v] of Object.entries(feat.properties ?? {})) {
      fields[k] = typeof v === 'number' ? 'Number' : 'String'
    }
  }
  return fields
}

export function vectorLayersOf(set: LayerSet) {
  return Object.entries(set).map(([id, feats]) => ({ id, fields: fieldsOf(feats), minzoom: 0, maxzoom: MAX_ZOOM }))
}

type VtTile = NonNullable<ReturnType<GeoJSONVT['getTile']>>

/** geojson-vt tile → MLT layer (same features, tile coordinates, rings without the closing point). */
function toMltLayer(name: string, tile: VtTile): MltLayer {
  const features: FeatureInput[] = tile.features.map((feat) => {
    const g = feat.geometry as unknown as number[][] | number[][][]
    const properties = Object.fromEntries(
      Object.entries((feat as unknown as { tags: Record<string, string | number> }).tags ?? {}),
    )
    if (feat.type === 1) {
      const pts = g as [number, number][]
      return {
        geometry: pts.length === 1 ? { type: 'Point', coordinates: pts[0]! } : { type: 'MultiPoint', coordinates: pts },
        properties,
      }
    }
    const parts = g as [number, number][][]
    if (feat.type === 2) {
      return {
        geometry:
          parts.length === 1
            ? { type: 'LineString', coordinates: parts[0]! }
            : { type: 'MultiLineString', coordinates: parts },
        properties,
      }
    }
    // the fixtures only have simple polygons: one outer ring per feature
    return { geometry: { type: 'Polygon', coordinates: parts.map((r) => r.slice(0, -1)) }, properties }
  })
  return { name, extent: 4096, features }
}

function buildTiles(set: LayerSet, encoding: 'mvt' | 'mlt' = 'mvt'): WriterTile[] {
  const indexes = Object.entries(set).map(([id, feats]) => {
    const fc: FeatureCollection = { type: 'FeatureCollection', features: feats }
    return [id, new GeoJSONVT(fc, { maxZoom: MAX_ZOOM, indexMaxZoom: MAX_ZOOM, indexMaxPoints: 0 })] as const
  })
  const tiles: WriterTile[] = []
  for (let z = 0; z <= MAX_ZOOM; z++) {
    for (let x = lon2tile(BOX[0], z); x <= lon2tile(BOX[2], z); x++) {
      for (let y = lat2tile(BOX[3], z); y <= lat2tile(BOX[1], z); y++) {
        const layers: Record<string, VtTile> = {}
        for (const [id, index] of indexes) {
          const tile = index.getTile(z, x, y)
          if (tile && tile.features.length) layers[id] = tile
        }
        if (!Object.keys(layers).length) continue
        const data =
          encoding === 'mlt'
            ? encodeTile(Object.entries(layers).map(([name, tile]) => toMltLayer(name, tile)))
            : fromGeojsonVt(layers, { version: 2, extent: 4096 })
        tiles.push({ z, x, y, data })
      }
    }
  }
  return tiles
}

function tilesetMetadata(name: string, set: LayerSet) {
  return {
    name,
    description: `map-vector-tile-compare synthetic fixture ${name}`,
    attribution: 'synthetic test data',
    vector_layers: vectorLayersOf(set),
  }
}

const CENTER: [number, number, number] = [6.88, 45.93, 12]

function write(rel: string, data: Uint8Array | string): void {
  const file = path.join(OUT, rel)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, data)
}

function main(): void {
  fs.rmSync(OUT, { recursive: true, force: true })
  for (const [name, set] of [
    ['a', SET_A],
    ['b', SET_B],
  ] as const) {
    const tiles = buildTiles(set)
    write(`${name}.pmtiles`, writePmtiles(tiles, { bounds: BOX, center: CENTER, metadata: tilesetMetadata(name, set) }))
    console.log(`${name}.pmtiles: ${tiles.length} tiles`)
  }

  // MLT copy of A (Q5: @maplibre/mlt has a JS encoder)
  const mlt = buildTiles(SET_A, 'mlt')
  write(
    'a-mlt.pmtiles',
    writePmtiles(mlt, { tileType: 6, bounds: BOX, center: CENTER, metadata: tilesetMetadata('a-mlt', SET_A) }),
  )
  console.log(`a-mlt.pmtiles: ${mlt.length} tiles`)

  // XYZ copy of B, plus a TileJSON pointing at it with a relative URL.
  const tilesB = buildTiles(SET_B)
  for (const t of tilesB) write(`xyz/${t.z}/${t.x}/${t.y}.pbf`, t.data)
  write(
    'tilejson.json',
    JSON.stringify(
      {
        tilejson: '3.0.0',
        name: 'b-xyz',
        tiles: ['./xyz/{z}/{x}/{y}.pbf'],
        minzoom: 0,
        maxzoom: MAX_ZOOM,
        bounds: BOX,
        center: CENTER,
        attribution: 'synthetic test data',
        vector_layers: vectorLayersOf(SET_B),
      },
      null,
      2,
    ),
  )

  const baseLayers = [
    { id: 'bg', type: 'background', paint: { 'background-color': '#eef' } },
    {
      id: 'landcover',
      type: 'fill',
      source: 'openmaptiles',
      'source-layer': 'landcover',
      paint: { 'fill-color': '#9c6', 'fill-opacity': 0.5 },
    },
    {
      id: 'roads',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation',
      paint: { 'line-color': '#c33', 'line-width': 2 },
    },
    {
      id: 'poi',
      type: 'circle',
      source: 'openmaptiles',
      'source-layer': 'poi',
      paint: { 'circle-color': '#036', 'circle-radius': 4 },
    },
    {
      id: 'poi-label',
      type: 'symbol',
      source: 'openmaptiles',
      'source-layer': 'poi',
      layout: { 'text-field': ['get', 'name'], 'text-font': ['Open Sans Regular'], 'text-size': 10 },
    },
  ]
  const omt = { type: 'vector', url: 'pmtiles://REPLACE_ME' }
  const styles: Record<string, unknown> = {
    'style-relative-glyphs.json': {
      version: 8,
      name: 'relative glyphs',
      glyphs: '../fonts/{fontstack}/{range}.pbf',
      sprite: './sprite',
      sources: { openmaptiles: omt },
      layers: baseLayers,
    },
    'style-custom-protocol.json': {
      version: 8,
      name: 'custom protocol',
      sources: {
        openmaptiles: omt,
        hillshade: { type: 'raster-dem', tiles: ['dem-shared://{z}/{x}/{y}'], encoding: 'terrarium', tileSize: 512 },
      },
      layers: [
        ...baseLayers.filter((l) => l.type !== 'symbol'),
        { id: 'hillshade', type: 'hillshade', source: 'hillshade' },
      ],
    },
    'style-two-vector-sources.json': {
      version: 8,
      name: 'two vector sources',
      sources: { openmaptiles: omt, extra: { type: 'vector', url: './tilejson.json' } },
      layers: [
        ...baseLayers.filter((l) => l.type !== 'symbol'),
        {
          id: 'extra-mountain',
          type: 'circle',
          source: 'extra',
          'source-layer': 'mountain',
          paint: { 'circle-color': '#f80', 'circle-radius': 6 },
        },
      ],
    },
    'style-newer-props.json': {
      version: 8,
      name: 'newer properties',
      sources: { openmaptiles: omt },
      layers: [
        ...baseLayers.filter((l) => l.type !== 'symbol' && l.id !== 'roads'),
        {
          id: 'roads',
          type: 'line',
          source: 'openmaptiles',
          'source-layer': 'transportation',
          paint: { 'line-color': '#c33', 'line-width': 2, 'line-future-glow-radius': 3 },
        },
      ],
    },
  }
  for (const [name, style] of Object.entries(styles)) write(name, JSON.stringify(style, null, 2))
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) main()
