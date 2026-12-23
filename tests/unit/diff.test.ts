import { describe, expect, it } from 'vitest'
import { computeDiff, fingerprint, highlightCollection, type DiffFeature } from '../../src/map/diff'

const pt = (sl: string, props: Record<string, unknown>, c: [number, number] = [6.8, 45.9]): DiffFeature => ({
  sourceLayer: sl,
  properties: props,
  geometry: { type: 'Point', coordinates: c },
  layerType: 'circle',
})
const ln = (sl: string, props: Record<string, unknown>): DiffFeature => ({
  sourceLayer: sl,
  properties: props,
  geometry: {
    type: 'LineString',
    coordinates: [
      [6.8, 45.9],
      [6.81, 45.91],
    ],
  },
  layerType: 'line',
})
const poly = (sl: string, props: Record<string, unknown>): DiffFeature => ({
  sourceLayer: sl,
  properties: props,
  geometry: {
    type: 'Polygon',
    coordinates: [
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 0],
      ],
    ],
  },
  layerType: 'fill',
})

describe('fingerprint', () => {
  it('uses osm_id, then id, then the feature id', () => {
    expect(fingerprint(pt('poi', { osm_id: 1, id: 2 }))).toBe('id:poi:1')
    expect(fingerprint(pt('poi', { id: 2 }))).toBe('id:poi:2')
    expect(fingerprint({ ...pt('poi', {}), id: 7 })).toBe('id:poi:7')
    expect(fingerprint(pt('poi', { ref: 'x' }), ['ref'])).toBe('id:poi:x')
  })
  it('falls back on name, class and the first coordinate (1e-5°)', () => {
    expect(fingerprint(pt('poi', { name: 'A', class: 'b' }, [6.8000001, 45.9]))).toBe('k:poi:A:b:[6.8,45.9]')
    expect(fingerprint(poly('landcover', { class: 'wood' }))).toBe('k:landcover::wood:[0,0]')
  })
})

describe('computeDiff', () => {
  const A = [
    pt('poi', { osm_id: 1 }),
    pt('poi', { osm_id: 2, class: 'x' }),
    ln('transportation', { osm_id: 9 }),
    poly('landcover', { osm_id: 5 }),
  ]
  const B = [
    pt('poi', { osm_id: 1 }),
    pt('poi', { osm_id: 2, class: 'y' }), // changed class, same id: not a diff
    pt('poi', { osm_id: 3 }),
    pt('poi', { osm_id: 3 }), // duplicate (tile buffer / label): counted once
    pt('mountain', { osm_id: 4 }),
    poly('landcover', { osm_id: 6 }),
    {
      sourceLayer: undefined,
      properties: {},
      geometry: { type: 'Point', coordinates: [0, 0] },
      layerType: 'background',
    } as DiffFeature,
  ]

  it('b-only (legacy behaviour)', () => {
    const r = computeDiff(A, B, { direction: 'b-only', polygons: false })
    expect(r.bOnly.map((f) => f.properties?.osm_id)).toEqual([3, 4])
    expect(r.aOnly).toEqual([])
  })
  it('a-only and both', () => {
    expect(computeDiff(A, B, { direction: 'a-only', polygons: false }).aOnly.map((f) => f.properties?.osm_id)).toEqual([
      9,
    ])
    const both = computeDiff(A, B, { direction: 'both', polygons: true })
    expect(both.bOnly.map((f) => f.properties?.osm_id)).toEqual([3, 4, 6])
    expect(both.aOnly.map((f) => f.properties?.osm_id)).toEqual([9, 5])
  })
  it('skips above the cap', () => {
    const r = computeDiff(A, B, { direction: 'both', polygons: false, cap: 3 })
    expect(r.tooMany).toBe(6)
    expect(r.bOnly).toEqual([])
  })
  it('highlight splits multi geometries and outlines polygons', () => {
    const fc = highlightCollection([
      {
        geometry: {
          type: 'MultiPoint',
          coordinates: [
            [0, 0],
            [1, 1],
          ],
        },
      },
      poly('x', {}),
    ])
    expect(fc.features.map((f) => f.geometry.type)).toEqual(['Point', 'Point', 'LineString'])
  })
})
