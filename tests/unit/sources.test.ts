import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { PMTiles, type RangeResponse, type Source } from 'pmtiles'
import { fillTemplate, layersFromMlt, layersFromMvt } from '../../src/sources/probe'
import { cleanVectorLayers, loadVectorLayers, OPENMAPTILES_LAYERS } from '../../src/sources/vector-layers'
import { tileAt } from '../../src/map/tiles'

const fixture = (rel: string) =>
  new Uint8Array(fs.readFileSync(path.join(import.meta.dirname, '../../public/fixtures', rel)))

class BufferSource implements Source {
  constructor(private buf: Uint8Array) {}
  getKey() {
    return 'mem'
  }
  async getBytes(offset: number, length: number): Promise<RangeResponse> {
    return { data: this.buf.slice(offset, offset + length).buffer }
  }
}

describe('tile probe decoders', () => {
  it('lists layers, fields and geometry types of an MVT tile', () => {
    const layers = layersFromMvt(fixture('xyz/12/2126/1458.pbf'))
    const poi = layers.find((l) => l.id === 'poi')
    expect(poi?.fields).toMatchObject({ osm_id: 'Number', name: 'String', class: 'String' })
    expect(poi?.geometry).toEqual(['Point'])
    expect(layers.find((l) => l.id === 'transportation')?.geometry).toEqual(['LineString'])
    expect(layersFromMvt(fixture('xyz/12/2126/1457.pbf')).map((l) => l.id)).toContain('mountain')
  })

  it('decodes the MLT fixture the same way', async () => {
    const pm = new PMTiles(new BufferSource(fixture('a-mlt.pmtiles')))
    expect((await pm.getHeader()).tileType).toBe(6)
    const tile = await pm.getZxy(12, 2126, 1458)
    const layers = layersFromMlt(new Uint8Array(tile!.data))
    expect(layers.map((l) => l.id).sort()).toEqual(['landcover', 'poi', 'transportation'])
    expect(layers.find((l) => l.id === 'landcover')?.geometry).toEqual(['Polygon'])
    expect(layers.find((l) => l.id === 'poi')?.fields).toMatchObject({ osm_id: 'Number', name: 'String' })
  })

  it('fills templates, including {-y}', () => {
    expect(fillTemplate('https://x/{z}/{x}/{y}.pbf', 3, 1, 2)).toBe('https://x/3/1/2.pbf')
    expect(fillTemplate('https://x/{z}/{x}/{-y}.pbf', 3, 1, 2)).toBe('https://x/3/1/5.pbf')
  })

  it('computes slippy tile coordinates', () => {
    expect(tileAt(6.88, 45.93, 12)).toEqual([12, 2126, 1458])
    expect(tileAt(0, 0, 0)).toEqual([0, 0, 0])
  })
})

describe('loadVectorLayers', () => {
  it('prefers metadata, then TileJSON, then the probe, then OpenMapTiles', async () => {
    const vl = [{ id: 'a' }]
    expect((await loadVectorLayers({ metadata: { vector_layers: vl } })).origin).toBe('metadata')
    expect((await loadVectorLayers({ metadata: {}, tilejson: { vector_layers: vl } })).origin).toBe('tilejson')
    const probed = await loadVectorLayers({ probe: async () => ({ layers: vl, origin: 'probe', probeZoom: 12 }) })
    expect(probed).toEqual({ layers: vl, origin: 'probe', probeZoom: 12 })
    const failed = await loadVectorLayers({
      probe: async () => {
        throw new Error('x')
      },
    })
    expect(failed).toEqual({ layers: OPENMAPTILES_LAYERS, origin: 'fallback' })
  })

  it('cleans untrusted vector_layers', () => {
    expect(cleanVectorLayers([{ id: 'x', fields: { a: 1 }, evil: true }, { nope: 1 }, 'str'])).toEqual([
      { id: 'x', fields: { a: '1' } },
    ])
  })
})
