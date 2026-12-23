import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { PMTiles, TileType, type RangeResponse, type Source } from 'pmtiles'
import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import { writePmtiles } from '../../tools/pmtiles-writer'

class BufferSource implements Source {
  constructor(private buf: Uint8Array) {}
  getKey() {
    return 'mem'
  }
  async getBytes(offset: number, length: number): Promise<RangeResponse> {
    return { data: this.buf.slice(offset, offset + length).buffer }
  }
}

describe('PMTiles writer', () => {
  it('writes an archive that pmtiles reads back', async () => {
    const tiles = [
      { z: 0, x: 0, y: 0, data: new Uint8Array([1, 2, 3]) },
      { z: 1, x: 1, y: 0, data: new Uint8Array([4, 5]) },
      { z: 12, x: 2126, y: 1459, data: new Uint8Array([6]) },
    ]
    const buf = writePmtiles(tiles, {
      bounds: [6.8, 45.8, 7, 46],
      center: [6.9, 45.9, 12],
      metadata: { vector_layers: [{ id: 'poi' }] },
      tileType: TileType.Mlt,
    })
    const pm = new PMTiles(new BufferSource(buf))
    const h = await pm.getHeader()
    expect(h.specVersion).toBe(3)
    expect(h.tileType).toBe(TileType.Mlt)
    expect([h.minZoom, h.maxZoom]).toEqual([0, 12])
    expect(h.minLon).toBeCloseTo(6.8)
    expect(await pm.getMetadata()).toEqual({ vector_layers: [{ id: 'poi' }] })
    for (const t of tiles) expect(new Uint8Array((await pm.getZxy(t.z, t.x, t.y))!.data)).toEqual(t.data)
    expect(await pm.getZxy(1, 0, 0)).toBeUndefined()
  })

  it('the committed fixtures are readable MVT archives with the expected layers', async () => {
    for (const [name, layers] of [
      ['a.pmtiles', ['poi', 'transportation', 'landcover']],
      ['b.pmtiles', ['poi', 'transportation', 'landcover', 'mountain']],
    ] as const) {
      const buf = new Uint8Array(fs.readFileSync(path.join(import.meta.dirname, '../../public/fixtures', name)))
      const pm = new PMTiles(new BufferSource(buf))
      const meta = (await pm.getMetadata()) as { vector_layers: { id: string }[] }
      expect(meta.vector_layers.map((l) => l.id)).toEqual(layers)
      const tile = await pm.getZxy(12, 2126, 1458)
      expect(tile).toBeDefined()
      const vt = new VectorTile(new PbfReader(new Uint8Array(tile!.data)))
      expect(Object.keys(vt.layers).length).toBeGreaterThan(0)
    }
  })
})
