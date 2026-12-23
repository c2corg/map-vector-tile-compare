/**
 * Minimal PMTiles v3 writer, used only to build the test fixtures (tools/make-fixtures.ts).
 *
 * Limits, on purpose: a single root directory (no leaf directories), no internal or tile
 * compression, no run-length deduplication. Good for a few hundred tiles at most.
 * Spec: https://github.com/protomaps/PMTiles/blob/main/spec/v3/spec.md
 */
import { zxyToTileId } from 'pmtiles'

export interface WriterTile {
  z: number
  x: number
  y: number
  data: Uint8Array
}

export interface WriterOptions {
  /** PMTiles tile type: 1 = MVT, 6 = MLT. */
  tileType?: number
  /** [minLon, minLat, maxLon, maxLat] */
  bounds: [number, number, number, number]
  /** [lon, lat, zoom] */
  center: [number, number, number]
  metadata: Record<string, unknown>
}

const HEADER_BYTES = 127

function writeVarint(out: number[], value: number): void {
  let v = value
  while (v >= 0x80) {
    out.push((v % 0x80) | 0x80)
    v = Math.floor(v / 0x80)
  }
  out.push(v)
}

function setUint64(view: DataView, offset: number, value: number): void {
  view.setUint32(offset, value % 2 ** 32, true)
  view.setUint32(offset + 4, Math.floor(value / 2 ** 32), true)
}

/** Builds a PMTiles v3 archive from a list of tiles. */
export function writePmtiles(tiles: WriterTile[], options: WriterOptions): Uint8Array {
  const sorted = tiles.map((t) => ({ ...t, tileId: zxyToTileId(t.z, t.x, t.y) })).sort((a, b) => a.tileId - b.tileId)

  // Tile data section, in tile id order (so the archive is "clustered").
  const entries: { tileId: number; offset: number; length: number }[] = []
  let offset = 0
  for (const t of sorted) {
    entries.push({ tileId: t.tileId, offset, length: t.data.length })
    offset += t.data.length
  }
  const tileDataLength = offset

  // Root directory: count, tile id deltas, run lengths, lengths, offsets (0 = contiguous).
  const dir: number[] = []
  writeVarint(dir, entries.length)
  let lastId = 0
  for (const e of entries) {
    writeVarint(dir, e.tileId - lastId)
    lastId = e.tileId
  }
  for (let i = 0; i < entries.length; i++) writeVarint(dir, 1)
  for (const e of entries) writeVarint(dir, e.length)
  entries.forEach((e, i) => {
    const prev = entries[i - 1]
    writeVarint(dir, i > 0 && prev && e.offset === prev.offset + prev.length ? 0 : e.offset + 1)
  })

  const metadata = new TextEncoder().encode(JSON.stringify(options.metadata))
  const rootOffset = HEADER_BYTES
  const metadataOffset = rootOffset + dir.length
  const tileDataOffset = metadataOffset + metadata.length
  const total = tileDataOffset + tileDataLength

  const out = new Uint8Array(total)
  const view = new DataView(out.buffer)
  out.set(new TextEncoder().encode('PMTiles'), 0)
  view.setUint8(7, 3)
  setUint64(view, 8, rootOffset)
  setUint64(view, 16, dir.length)
  setUint64(view, 24, metadataOffset)
  setUint64(view, 32, metadata.length)
  setUint64(view, 40, 0) // leaf directories offset
  setUint64(view, 48, 0) // leaf directories length
  setUint64(view, 56, tileDataOffset)
  setUint64(view, 64, tileDataLength)
  setUint64(view, 72, entries.length) // addressed tiles
  setUint64(view, 80, entries.length) // tile entries
  setUint64(view, 88, entries.length) // tile contents
  view.setUint8(96, 1) // clustered
  view.setUint8(97, 1) // internal compression: none
  view.setUint8(98, 1) // tile compression: none
  view.setUint8(99, options.tileType ?? 1)
  const zooms = sorted.map((t) => t.z)
  view.setUint8(100, Math.min(...zooms))
  view.setUint8(101, Math.max(...zooms))
  const [minLon, minLat, maxLon, maxLat] = options.bounds
  view.setInt32(102, Math.round(minLon * 1e7), true)
  view.setInt32(106, Math.round(minLat * 1e7), true)
  view.setInt32(110, Math.round(maxLon * 1e7), true)
  view.setInt32(114, Math.round(maxLat * 1e7), true)
  const [cLon, cLat, cZoom] = options.center
  view.setUint8(118, cZoom)
  view.setInt32(119, Math.round(cLon * 1e7), true)
  view.setInt32(123, Math.round(cLat * 1e7), true)

  out.set(Uint8Array.from(dir), rootOffset)
  out.set(metadata, metadataOffset)
  let pos = tileDataOffset
  for (const t of sorted) {
    out.set(t.data, pos)
    pos += t.data.length
  }
  return out
}
