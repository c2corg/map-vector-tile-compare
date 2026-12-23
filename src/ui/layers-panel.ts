/**
 * Layers panel (legacy `rebuildLayerPanel`, design §7.1): one checkbox per source-layer that
 * toggles every style layer using it, on both maps. Rebuilt after every apply. Adds "A only" /
 * "B only" badges, [all]/[none], a text filter and Alt-click = solo.
 */
import type { Map as MlMap } from 'maplibre-gl'
import type { SideId } from '../config/types'
import { t } from '../i18n'
import type { SideState } from '../map/side'
import { ORIGINAL_VISIBILITY } from '../map/visibility'
import { byId, clear, h } from './dom'

export interface LayerRow {
  id: string
  badge?: 'A' | 'B'
}

function styleSourceLayers(map: MlMap): string[] {
  const style = map.getStyle()
  return (style?.layers ?? []).flatMap((l) => ('source-layer' in l && l['source-layer'] ? [l['source-layer']] : []))
}

/** Source-layers present in a side's tiles (or, if unknown, in its style). */
export function sideLayerSet(map: MlMap, state: SideState): Set<string> {
  const vl = state.info?.vectorLayers
  if (vl && vl.origin !== 'fallback') return new Set(vl.layers.map((l) => l.id))
  return new Set(styleSourceLayers(map))
}

/** Union of the source-layers used by both styles, sorted, with one-side badges. */
export function computeLayerRows(styleIds: Record<SideId, string[]>, sets: Record<SideId, Set<string>>): LayerRow[] {
  const ids = [...new Set([...styleIds.A, ...styleIds.B])].sort()
  const bothKnown = sets.A.size > 0 && sets.B.size > 0
  return ids.map((id) => {
    const inA = sets.A.has(id)
    const inB = sets.B.has(id)
    if (bothKnown && inA && !inB) return { id, badge: 'A' }
    if (bothKnown && inB && !inA) return { id, badge: 'B' }
    return { id }
  })
}

/**
 * Applies the hidden set to one map. A source-layer that is shown again gets back the visibility
 * its style gave each layer: layers the style hides itself (e.g. the cartes.app hiking routes,
 * switched on by that app's UI) stay hidden.
 */
export function applyHiddenLayers(
  map: Pick<MlMap, 'getStyle' | 'getLayoutProperty' | 'setLayoutProperty'>,
  hidden: Set<string>,
): void {
  const style = map.getStyle()
  for (const l of style?.layers ?? []) {
    if (!('source-layer' in l) || !l['source-layer']) continue
    const original = (l.metadata as Record<string, unknown> | undefined)?.[ORIGINAL_VISIBILITY]
    const vis = hidden.has(l['source-layer']) ? 'none' : original === 'none' ? 'none' : 'visible'
    if (map.getLayoutProperty(l.id, 'visibility') !== vis) map.setLayoutProperty(l.id, 'visibility', vis)
  }
}

export interface LayersPanelHost {
  maps: Record<SideId, MlMap>
  sides: Record<SideId, SideState>
  getHidden(): string[]
  setHidden(hidden: string[]): void
  /** re-applies a side (new tile probe at the current view) */
  rescan?(side: SideId): void
}

let filterText = ''

export function rebuildLayerPanel(host: LayersPanelHost): void {
  const list = byId('layers-list')
  clear(list)
  const styleIds = { A: styleSourceLayers(host.maps.A), B: styleSourceLayers(host.maps.B) }
  const sets = { A: sideLayerSet(host.maps.A, host.sides.A), B: sideLayerSet(host.maps.B, host.sides.B) }
  const rows = computeLayerRows(styleIds, sets)
  const hidden = new Set(host.getHidden())

  const origin = byId('layers-origin')
  clear(origin)
  for (const side of ['A', 'B'] as const) {
    const vl = host.sides[side].info?.vectorLayers
    if (!vl) continue
    const key = `layers.origin.${vl.origin}` as const
    const line = h('div', { class: `origin origin-${vl.origin}` }, t(key, { side, z: vl.probeZoom ?? '' }))
    if ((vl.origin === 'probe' || vl.origin === 'fallback') && host.rescan) {
      line.append(
        ' ',
        h(
          'button',
          { type: 'button', class: 'link-button', on: { click: () => host.rescan?.(side) } },
          t('layers.rescan'),
        ),
      )
    }
    origin.appendChild(line)
  }

  if (!rows.length) {
    list.appendChild(h('i', null, t('layers.empty')))
    return
  }
  for (const row of rows) {
    const cb = h('input', { type: 'checkbox', checked: !hidden.has(row.id), value: row.id })
    const label = h(
      'label',
      { class: 'layer-row', title: t('layers.soloHint'), dataset: { layer: row.id } },
      cb,
      ' ' + row.id,
      row.badge
        ? h('span', { class: `badge badge-${row.badge}` }, row.badge === 'A' ? t('layers.aOnly') : t('layers.bOnly'))
        : null,
    )
    label.hidden = !!filterText && !row.id.toLowerCase().includes(filterText)
    label.addEventListener('click', (e) => {
      if (!e.altKey) return
      e.preventDefault()
      host.setHidden(rows.map((r) => r.id).filter((id) => id !== row.id))
      rebuildLayerPanel(host)
    })
    cb.addEventListener('change', () => {
      const next = new Set(host.getHidden())
      if (cb.checked) next.delete(row.id)
      else next.add(row.id)
      host.setHidden([...next])
    })
    list.appendChild(label)
  }
}

/** Wires the [all] / [none] buttons and the filter (once). */
export function setupLayersPanel(host: LayersPanelHost): void {
  byId('layers-all').addEventListener('click', () => {
    host.setHidden([])
    rebuildLayerPanel(host)
  })
  byId('layers-none').addEventListener('click', () => {
    const ids = [...byId('layers-list').querySelectorAll<HTMLElement>('.layer-row')].map((el) => el.dataset.layer ?? '')
    host.setHidden(ids)
    rebuildLayerPanel(host)
  })
  const filter = byId<HTMLInputElement>('layers-filter')
  filter.addEventListener('input', () => {
    filterText = filter.value.trim().toLowerCase()
    for (const el of byId('layers-list').querySelectorAll<HTMLElement>('.layer-row')) {
      el.hidden = !!filterText && !(el.dataset.layer ?? '').toLowerCase().includes(filterText)
    }
  })
}
