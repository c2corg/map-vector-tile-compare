/**
 * View, zoom buttons and hash sync (legacy `parseHash`, `setupZoomAndHashSync`, design §7.5).
 */
import type { LngLatBoundsLike, Map as MlMap } from 'maplibre-gl'
import type { SideId, ViewState } from '../config/types'
import { byId, clear, h } from '../ui/dom'

export const DEFAULT_ZOOM_BUTTONS = [10, 11, 12, 14]
export const WORLD_VIEW: ViewState = { zoom: 1, lat: 20, lng: 0 }

export function currentView(map: MlMap): ViewState {
  const c = map.getCenter()
  const v: ViewState = { zoom: map.getZoom(), lat: c.lat, lng: c.lng }
  const bearing = map.getBearing()
  const pitch = map.getPitch()
  if (bearing) v.bearing = bearing
  if (pitch) v.pitch = pitch
  return v
}

export function jumpToView(maps: MlMap[], v: ViewState): void {
  for (const m of maps) m.jumpTo({ center: [v.lng, v.lat], zoom: v.zoom, bearing: v.bearing ?? 0, pitch: v.pitch ?? 0 })
}

export function fitToBounds(maps: MlMap[], bounds: [number, number, number, number]): void {
  const b: LngLatBoundsLike = [
    [bounds[0], bounds[1]],
    [bounds[2], bounds[3]],
  ]
  for (const m of maps) m.fitBounds(b, { animate: false, padding: 20, maxZoom: 16 })
}

/** Zoom shortcut buttons (legacy `data-z` buttons). */
export function setupZoomButtons(maps: () => Record<SideId, MlMap>, zooms = DEFAULT_ZOOM_BUTTONS): void {
  const box = byId('zoom-buttons')
  clear(box)
  zooms.forEach((z, i) => {
    const btn = h('button', { type: 'button', dataset: { z: String(z) }, title: `${i + 1}` }, `z${z}`)
    btn.addEventListener('click', () => zoomTo(maps(), z))
    box.appendChild(btn)
  })
}

export function zoomTo(maps: Record<SideId, MlMap>, z: number): void {
  maps.A.jumpTo({ center: maps.A.getCenter(), zoom: z })
  maps.B.jumpTo({ center: maps.A.getCenter(), zoom: z })
}

/** Live zoom label; `onMoveEnd` updates the hash (replaceState, never pushState). */
export function setupZoomAndHashSync(map: MlMap, onMoveEnd: () => void): () => void {
  const zoomLabel = byId('zoom-label')
  const update = () => {
    const z = map.getZoom()
    zoomLabel.textContent = `z${z.toFixed(2)}`
    for (const b of document.querySelectorAll<HTMLButtonElement>('#zoom-buttons button')) {
      b.setAttribute('aria-pressed', String(Math.abs(Number(b.dataset.z) - z) < 0.01))
    }
  }
  update()
  map.on('move', update)
  map.on('moveend', onMoveEnd)
  return () => {
    map.off('move', update)
    map.off('moveend', onMoveEnd)
  }
}
