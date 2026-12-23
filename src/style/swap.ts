/**
 * swapVectorSource (legacy name kept, design §6.5): points one vector source of a style at the
 * side's tiles.
 */
import type { StyleSpecification, VectorSourceSpecification } from 'maplibre-gl'
import type { SourceReplacement } from '../config/types'
import { UserError } from '../sources/errors'

export interface VectorSourceInfo {
  id: string
  /** host of its current URL, for the drawer dropdown */
  host: string
}

export function listVectorSources(style: StyleSpecification): VectorSourceInfo[] {
  return Object.entries(style.sources ?? {})
    .filter(([, s]) => s.type === 'vector')
    .map(([id, s]) => {
      const v = s as VectorSourceSpecification
      const u = v.url ?? v.tiles?.[0] ?? ''
      let host: string
      try {
        host = u.startsWith('pmtiles://') ? 'pmtiles' : new URL(u).host
      } catch {
        host = u.slice(0, 40)
      }
      return { id, host }
    })
}

/** Legacy rule: `openmaptiles` if it is vector, otherwise the first vector source. */
export function resolveAutoSource(style: StyleSpecification): string | undefined {
  if (style.sources?.openmaptiles?.type === 'vector') return 'openmaptiles'
  return Object.keys(style.sources ?? {}).find((k) => style.sources[k]?.type === 'vector')
}

/** Which source would be replaced (undefined for `none`); throws when it can't be found. */
export function targetSource(style: StyleSpecification, replace: SourceReplacement): string | undefined {
  if (replace.mode === 'none') return undefined
  if (replace.mode === 'auto') {
    const id = resolveAutoSource(style)
    if (!id) throw new UserError('err.noVectorSource')
    return id
  }
  if (style.sources?.[replace.sourceId]?.type !== 'vector')
    throw new UserError('err.sourceMissing', { id: replace.sourceId })
  return replace.sourceId
}

const DELETED_KEYS = ['url', 'tiles', 'encoding', 'minzoom', 'maxzoom', 'bounds', 'scheme'] as const

/**
 * Returns a copy of `style` where the target source (see `targetSource`) is replaced by
 * `sourceSpec`. The replaced source keeps its other keys (attribution, promoteId…), except the
 * ones that describe the old tiles; the tiles' own attribution wins when present.
 */
export function swapVectorSource(
  style: StyleSpecification,
  sourceSpec: VectorSourceSpecification,
  replace: SourceReplacement,
): { style: StyleSpecification; sourceId?: string } {
  const clone = structuredClone(style)
  const id = targetSource(clone, replace)
  if (!id) return { style: clone }
  const src = { ...(clone.sources[id] as VectorSourceSpecification) } as Record<string, unknown>
  for (const k of DELETED_KEYS) delete src[k]
  clone.sources[id] = { ...src, ...sourceSpec } as VectorSourceSpecification
  return { style: clone, sourceId: id }
}
