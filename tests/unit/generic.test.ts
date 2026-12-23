import { describe, expect, it } from 'vitest'
import { AREA_LAYERS, buildGenericStyle, hashColor } from '../../src/style/generic'
import { OPENMAPTILES_LAYERS } from '../../src/sources/vector-layers'

// ---- verbatim copy of the legacy page's function (legacy/index.html, before the port) -------
const isPoint = ['match', ['geometry-type'], ['Point', 'MultiPoint'], true, false]
const isLine = ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false]
const isPolygon = ['match', ['geometry-type'], ['Polygon', 'MultiPolygon'], true, false]
/* eslint-disable */
function legacyBuildGenericStyle(vectorLayers: any[], pmtilesUrl: string) {
  const layers: any[] = [{ id: 'background', type: 'background', paint: { 'background-color': '#f7f6f1' } }]
  for (const vl of vectorLayers) {
    const { base, dark } = hashColor(vl.id)
    const hasName = !!(vl.fields && vl.fields.name)
    layers.push(
      {
        id: `${vl.id}--fill`,
        type: 'fill',
        source: 'planet',
        'source-layer': vl.id,
        filter: isPolygon,
        paint: { 'fill-color': base, 'fill-opacity': 0.35, 'fill-outline-color': dark },
      },
      {
        id: `${vl.id}--line`,
        type: 'line',
        source: 'planet',
        'source-layer': vl.id,
        filter: isLine,
        paint: { 'line-color': dark, 'line-width': 1.3, 'line-opacity': 0.9 },
      },
      {
        id: `${vl.id}--circle`,
        type: 'circle',
        source: 'planet',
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
          source: 'planet',
          'source-layer': vl.id,
          filter: ['all', isPoint, ['has', 'name']],
          layout: {
            'text-field': ['get', 'name'],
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
          source: 'planet',
          'source-layer': vl.id,
          filter: ['all', isLine, ['has', 'name']],
          layout: {
            'symbol-placement': 'line',
            'text-field': ['get', 'name'],
            'text-font': ['Open Sans Regular'],
            'text-size': 10,
            'text-optional': true,
          },
          paint: { 'text-color': dark, 'text-halo-color': '#fff', 'text-halo-width': 1.2 },
        },
      )
    }
  }
  return {
    version: 8,
    glyphs: 'https://orangemug.github.io/font-glyphs/glyphs/{fontstack}/{range}.pbf',
    sources: { planet: { type: 'vector', url: `pmtiles://${pmtilesUrl}` } },
    layers,
  }
}
/* eslint-enable */

describe('buildGenericStyle (port of the legacy function)', () => {
  const input = [
    { id: 'poi', fields: { name: 'String', class: 'String' } },
    { id: 'transportation', fields: { class: 'String' } },
    ...OPENMAPTILES_LAYERS,
  ]

  it('gives the same output as the legacy page for the same input (area layers aside)', () => {
    const url = 'http://localhost:8090/base.pmtiles'
    const nonArea = input.filter((l) => !AREA_LAYERS.has(l.id))
    expect(buildGenericStyle(nonArea, { type: 'vector', url: `pmtiles://${url}` })).toEqual(
      legacyBuildGenericStyle(nonArea, url),
    )
  })

  it('draws large-area layers (landcover...) faintly, below everything else', () => {
    const s = buildGenericStyle(input, { type: 'vector', url: 'x' })
    const ids = s.layers.map((l) => l.id)
    const areaFills = ['landuse--fill', 'park--fill', 'landcover--fill']
    for (const id of areaFills) expect(ids.indexOf(id)).toBeLessThan(ids.indexOf('poi--fill'))
    expect(ids[0]).toBe('background')
    const landcover = s.layers.find((l) => l.id === 'landcover--fill')
    expect(landcover).toMatchObject({ paint: { 'fill-opacity': 0.06 } })
    expect(s.layers.find((l) => l.id === 'water--fill')).toMatchObject({ paint: { 'fill-opacity': 0.35 } })
    expect(s.layers).toHaveLength(legacyBuildGenericStyle(input, 'x').layers.length)
  })

  it('honours the options', () => {
    const s = buildGenericStyle(
      input.slice(0, 2),
      { type: 'vector', tiles: ['https://x/{z}/{x}/{y}.pbf'] },
      {
        labels: true,
        labelField: 'class',
        background: '#000',
      },
    )
    expect(s.layers[0]).toMatchObject({ paint: { 'background-color': '#000' } })
    expect(s.layers.filter((l) => l.type === 'symbol')).toHaveLength(4)
    expect(
      buildGenericStyle(input.slice(0, 2), { type: 'vector', url: 'x' }, { labels: false }).layers.some(
        (l) => l.type === 'symbol',
      ),
    ).toBe(false)
    expect(s.sources.planet).toEqual({ type: 'vector', tiles: ['https://x/{z}/{x}/{y}.pbf'] })
  })

  it('hashColor is stable', () => {
    expect(hashColor('poi')).toEqual(hashColor('poi'))
    expect(hashColor('poi').base).toMatch(/^hsl\(\d+ 70% 45%\)$/)
  })
})
