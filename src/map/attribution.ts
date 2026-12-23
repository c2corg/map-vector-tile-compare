/**
 * Attribution control with an extra, replaceable custom attribution (the demo's ODbL notice).
 * maplibre only reads `customAttribution` when the control is added: the control is replaced.
 */
import { AttributionControl, type Map as MlMap } from 'maplibre-gl'

/** maplibre's own default custom attribution (lost when the control is created by hand). */
const MAPLIBRE = '<a href="https://maplibre.org/" target="_blank" rel="noopener noreferrer">MapLibre</a>'
const controls = new WeakMap<MlMap, { control: AttributionControl; extra: string }>()

/**
 * Shows `extra` (sanitised HTML, see config/demo.ts `attributionHtml`) after the sources'
 * attributions, or nothing extra when empty. Create the map with `attributionControl: false`.
 */
export function setExtraAttribution(map: MlMap, extra = ''): void {
  const current = controls.get(map)
  if (current && current.extra === extra) return
  if (current) map.removeControl(current.control)
  const control = new AttributionControl({ compact: true, customAttribution: extra ? [extra, MAPLIBRE] : MAPLIBRE })
  map.addControl(control)
  controls.set(map, { control, extra })
}
