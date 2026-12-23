/**
 * Click inspector (legacy `setupClickInspector`, `queryAround`, `popupHtmlFor`, design §7.2).
 * The popup is built with DOM nodes and textContent only (D8): tile values are untrusted.
 */
import { Popup, type LngLat, type Map as MlMap, type MapGeoJSONFeature, type PointLike } from 'maplibre-gl'
import { t } from '../i18n'
import { h } from '../ui/dom'
import { DIFF_SOURCE_ID } from './diff'
import { tileAt } from './tiles'

export { tileAt }

/** A few pixels around the click: small circles (~3 px) are otherwise hard to hit. */
export const CLICK_TOLERANCE_PX = 4
export const MAX_FEATURES = 50
export const MAX_VALUE_CHARS = 300

export function queryAround(map: MlMap, point: { x: number; y: number }): MapGeoJSONFeature[] {
  const box: [PointLike, PointLike] = [
    [point.x - CLICK_TOLERANCE_PX, point.y - CLICK_TOLERANCE_PX],
    [point.x + CLICK_TOLERANCE_PX, point.y + CLICK_TOLERANCE_PX],
  ]
  return map.queryRenderedFeatures(box).filter((f) => f.layer.type !== 'background' && f.source !== DIFF_SOURCE_ID)
}

/** Minimal feature shape used by the popup (plain data in unit tests). */
export interface InspectFeature {
  sourceLayer?: string
  layer?: { id: string }
  geometry?: { type: string } | null
  properties?: Record<string, unknown> | null
  id?: string | number
}

/** Removes duplicates (same source-layer and properties, e.g. a line and its label). */
export function dedupeFeatures<F extends InspectFeature>(features: F[]): F[] {
  const seen = new Set<string>()
  return features.filter((f) => {
    const key = `${f.sourceLayer}|${JSON.stringify(f.properties)}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** A value cell; long values are cut with a "more" toggle. */
export function valueCell(v: unknown): HTMLTableCellElement {
  const s = typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v)
  const td = h('td')
  if (s.length <= MAX_VALUE_CHARS) {
    td.textContent = s
    return td
  }
  const span = h('span', null, s.slice(0, MAX_VALUE_CHARS) + '…')
  const more = h('button', { type: 'button', class: 'link-button' }, t('inspector.more'))
  more.addEventListener('click', () => {
    span.textContent = s
    more.remove()
  })
  td.append(span, ' ', more)
  return td
}

/** One feature block: source-layer, geometry type, id, sorted properties. */
export function featureBlock(f: InspectFeature, cls = ''): HTMLElement {
  const props = f.properties || {}
  const keys = Object.keys(props).sort()
  const table = h('table')
  if (keys.length) {
    for (const k of keys) table.appendChild(h('tr', { dataset: { key: k } }, h('td', null, k), valueCell(props[k])))
  } else {
    table.appendChild(h('tr', null, h('td', { colSpan: 2 }, h('i', null, t('inspector.noProps')))))
  }
  return h(
    'div',
    { class: `feat ${cls}`.trim() },
    h('b', null, f.sourceLayer ?? f.layer?.id ?? ''),
    ' ',
    h('span', { class: 'geom' }, f.geometry?.type ?? ''),
    f.id !== undefined && f.id !== null ? h('span', { class: 'geom' }, ` #${f.id}`) : null,
    table,
  )
}

/** Replaces the legacy `popupHtmlFor(features)`: same content, as DOM nodes. */
export function popupContentFor(features: InspectFeature[]): HTMLElement {
  const box = h('div', { class: 'inspector' })
  const list = dedupeFeatures(features).slice(0, MAX_FEATURES)
  if (!list.length) {
    box.appendChild(h('i', null, t('inspector.empty')))
    return box
  }
  for (const f of list) box.appendChild(featureBlock(f))
  return box
}

/** Header line: `z12.34 · tile 12/2134/1467 · 45.9056, 6.8827` with a copy button. */
export function popupHeader(zoom: number, lngLat: LngLat | { lng: number; lat: number }): HTMLElement {
  const [z, x, y] = tileAt(lngLat.lng, lngLat.lat, zoom)
  const text = `z${zoom.toFixed(2)} · ${t('inspector.tile')} ${z}/${x}/${y} · ${lngLat.lat.toFixed(4)}, ${lngLat.lng.toFixed(4)}`
  const copy = h('button', { type: 'button', class: 'link-button', title: t('inspector.copy') }, '⧉')
  copy.addEventListener('click', () => void navigator.clipboard?.writeText(text))
  return h('div', { class: 'popup-header' }, text, ' ', copy)
}

export interface InspectorHooks {
  /** builds the popup body for a click on `map` (A|B variant in main) */
  content: (map: MlMap, point: { x: number; y: number }, lngLat: LngLat) => HTMLElement
}

let openPopup: Popup | undefined

export function closeInspectorPopup(): boolean {
  if (!openPopup?.isOpen()) return false
  openPopup.remove()
  return true
}

export function setupClickInspector(map: MlMap, hooks?: InspectorHooks): void {
  map.on('click', (e) => {
    openPopup?.remove()
    const body = hooks
      ? hooks.content(map, e.point, e.lngLat)
      : popupContentFor(queryAround(map, e.point) as unknown as InspectFeature[])
    const content = h('div', null, popupHeader(map.getZoom(), e.lngLat), body)
    openPopup = new Popup({ maxWidth: '420px' }).setLngLat(e.lngLat).setDOMContent(content).addTo(map)
  })
  map.on('mousemove', (e) => {
    map.getCanvas().style.cursor = queryAround(map, e.point).length ? 'pointer' : ''
  })
}

/** One block per feature, with the rows that differ from `other` highlighted (A|B variant). */
function comparedBlock(f: InspectFeature, other: InspectFeature | undefined): HTMLElement {
  const block = featureBlock(f, other ? '' : 'unpaired')
  if (!other) return block
  const mine = f.properties || {}
  const theirs = other.properties || {}
  for (const row of block.querySelectorAll<HTMLTableRowElement>('tr[data-key]')) {
    const k = row.dataset.key!
    if (!(k in theirs)) row.classList.add('prop-missing')
    else if (JSON.stringify(theirs[k]) !== JSON.stringify(mine[k])) row.classList.add('prop-diff')
  }
  return block
}

/**
 * A|B popup (design §7.2): features at the same point on both maps, paired with `key`
 * (the diff fingerprint). Differing properties are highlighted, properties missing on the other
 * side struck through, unpaired features listed under "only in A / only in B".
 */
export function popupCompareContent(
  a: InspectFeature[],
  b: InspectFeature[],
  key: (f: InspectFeature) => string,
): HTMLElement {
  const la = dedupeFeatures(a).slice(0, MAX_FEATURES)
  const lb = dedupeFeatures(b).slice(0, MAX_FEATURES)
  const box = h('div', { class: 'inspector inspector-ab' }, h('h6', null, 'A'), h('h6', null, 'B'))
  if (!la.length && !lb.length) {
    box.appendChild(h('i', null, t('inspector.empty')))
    return box
  }
  const byKeyB = new Map<string, InspectFeature>()
  for (const f of lb) if (!byKeyB.has(key(f))) byKeyB.set(key(f), f)
  const paired = new Set<InspectFeature>()
  const onlyA: InspectFeature[] = []
  for (const fa of la) {
    const fb = byKeyB.get(key(fa))
    if (fb && !paired.has(fb)) {
      paired.add(fb)
      box.append(
        h('div', { class: 'pair-a' }, comparedBlock(fa, fb)),
        h('div', { class: 'pair-b' }, comparedBlock(fb, fa)),
      )
    } else onlyA.push(fa)
  }
  const onlyB = lb.filter((f) => !paired.has(f))
  if (onlyA.length || onlyB.length) {
    box.append(
      h(
        'div',
        { class: 'only-a' },
        onlyA.length ? h('h6', null, t('inspector.onlyIn', { side: 'A' })) : null,
        onlyA.map((f) => comparedBlock(f, undefined)),
      ),
      h(
        'div',
        { class: 'only-b' },
        onlyB.length ? h('h6', null, t('inspector.onlyIn', { side: 'B' })) : null,
        onlyB.map((f) => comparedBlock(f, undefined)),
      ),
    )
  }
  return box
}
