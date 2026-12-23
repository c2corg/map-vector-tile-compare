/**
 * Where the list of source-layers comes from (legacy `loadVectorLayers`, design §6.1):
 * metadata (PMTiles) → TileJSON → tile probe → the OpenMapTiles list as a last resort.
 */

export interface VectorLayer {
  id: string
  fields?: Record<string, string>
  minzoom?: number
  maxzoom?: number
  description?: string
  /** set by the tile probe: geometry types seen */
  geometry?: string[]
}

export type VectorLayersOrigin = 'metadata' | 'tilejson' | 'probe' | 'fallback'

export interface VectorLayersResult {
  layers: VectorLayer[]
  origin: VectorLayersOrigin
  /** zoom of the probed tile, when origin = 'probe' */
  probeZoom?: number
}

/** Last resort when the layer list is unknown: the "Cartes" / OpenMapTiles schema
 * (legacy FALLBACK_VECTOR_LAYERS, from tilemaker/resources/config-openmaptiles.json). */
export const OPENMAPTILES_LAYERS: VectorLayer[] = [
  'place',
  'boundary',
  'poi',
  'housenumber',
  'waterway',
  'transportation',
  'transportation_name',
  'building',
  'water',
  'water_name',
  'aeroway',
  'aerodrome_label',
  'park',
  'landuse',
  'landcover',
  'mountain',
  'route',
].map((id) => ({ id, fields: { name: 'String' } }))

/** Keeps only well-formed entries of an untrusted `vector_layers` array. */
export function cleanVectorLayers(v: unknown): VectorLayer[] {
  if (!Array.isArray(v)) return []
  const out: VectorLayer[] = []
  for (const l of v) {
    if (!l || typeof l !== 'object' || typeof (l as VectorLayer).id !== 'string') continue
    const src = l as Record<string, unknown>
    const layer: VectorLayer = { id: String(src.id).slice(0, 256) }
    if (src.fields && typeof src.fields === 'object') {
      layer.fields = Object.fromEntries(
        Object.entries(src.fields as Record<string, unknown>).map(([k, val]) => [k, String(val)]),
      )
    }
    if (typeof src.minzoom === 'number') layer.minzoom = src.minzoom
    if (typeof src.maxzoom === 'number') layer.maxzoom = src.maxzoom
    out.push(layer)
  }
  return out
}

/**
 * Picks the layer list from the first source that has one. `probe` is only called when the
 * metadata has no layers (M2: XYZ templates and TileJSON without vector_layers).
 */
export async function loadVectorLayers(src: {
  metadata?: unknown
  tilejson?: unknown
  probe?: () => Promise<VectorLayersResult | undefined>
}): Promise<VectorLayersResult> {
  const fromMeta = cleanVectorLayers((src.metadata as { vector_layers?: unknown } | undefined)?.vector_layers)
  if (fromMeta.length) return { layers: fromMeta, origin: 'metadata' }
  const fromTj = cleanVectorLayers((src.tilejson as { vector_layers?: unknown } | undefined)?.vector_layers)
  if (fromTj.length) return { layers: fromTj, origin: 'tilejson' }
  if (src.probe) {
    try {
      const probed = await src.probe()
      if (probed && probed.layers.length) return probed
    } catch {
      // a failed probe falls back to the OpenMapTiles list (the status says so)
    }
  }
  return { layers: OPENMAPTILES_LAYERS, origin: 'fallback' }
}
