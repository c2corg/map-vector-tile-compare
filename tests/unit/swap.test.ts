import { describe, expect, it } from 'vitest'
import type { StyleSpecification } from 'maplibre-gl'
import { listVectorSources, resolveAutoSource, swapVectorSource } from '../../src/style/swap'
import { UserError } from '../../src/sources/errors'

const style = (): StyleSpecification => ({
  version: 8,
  sources: {
    dem: { type: 'raster-dem', tiles: ['https://d/{z}/{x}/{y}.png'] },
    first: { type: 'vector', tiles: ['https://f/{z}/{x}/{y}.pbf'], maxzoom: 14 },
    openmaptiles: {
      type: 'vector',
      url: 'https://omt/tiles.json',
      encoding: 'mlt',
      minzoom: 2,
      maxzoom: 14,
      bounds: [0, 0, 1, 1],
      scheme: 'tms',
      attribution: 'OSM',
      promoteId: 'osm_id',
    },
  },
  layers: [],
})
const spec = { type: 'vector' as const, url: 'pmtiles://https://x/a.pmtiles' }

describe('swapVectorSource', () => {
  it('auto: replaces openmaptiles and deletes the old tiles keys', () => {
    const { style: s, sourceId } = swapVectorSource(style(), spec, { mode: 'auto' })
    expect(sourceId).toBe('openmaptiles')
    expect(s.sources.openmaptiles).toEqual({
      type: 'vector',
      url: 'pmtiles://https://x/a.pmtiles',
      attribution: 'OSM',
      promoteId: 'osm_id',
    })
    expect(s.sources.first).toEqual(style().sources.first)
  })

  it('auto: falls back to the first vector source', () => {
    const st = style()
    delete st.sources.openmaptiles
    expect(resolveAutoSource(st)).toBe('first')
    expect(swapVectorSource(st, spec, { mode: 'auto' }).style.sources.first).toEqual(spec)
  })

  it('the tiles attribution wins', () => {
    const s = swapVectorSource(style(), { ...spec, attribution: 'mine' }, { mode: 'auto' }).style
    expect((s.sources.openmaptiles as { attribution?: string }).attribution).toBe('mine')
  })

  it('source: replaces exactly that one, or errors', () => {
    expect(swapVectorSource(style(), spec, { mode: 'source', sourceId: 'first' }).style.sources.first).toEqual(spec)
    expect(() => swapVectorSource(style(), spec, { mode: 'source', sourceId: 'dem' })).toThrow(UserError)
    expect(() => swapVectorSource(style(), spec, { mode: 'source', sourceId: 'nope' })).toThrow(UserError)
  })

  it('none: leaves the style as is', () => {
    expect(swapVectorSource(style(), spec, { mode: 'none' })).toEqual({ style: style() })
  })

  it('no vector source: explicit error', () => {
    const st: StyleSpecification = { version: 8, sources: {}, layers: [] }
    expect(() => swapVectorSource(st, spec, { mode: 'auto' })).toThrow(/noVectorSource/)
  })

  it('does not modify its input', () => {
    const st = style()
    swapVectorSource(st, spec, { mode: 'auto' })
    expect(st).toEqual(style())
  })

  it('lists vector sources with their host', () => {
    expect(listVectorSources(style())).toEqual([
      { id: 'first', host: 'f' },
      { id: 'openmaptiles', host: 'omt' },
    ])
  })
})
