/** Pure tile maths (no MapLibre import, unit-testable in node). */

/** Slippy-map tile coordinates of a point at an integer zoom. */
export function tileAt(lng: number, lat: number, zoom: number): [number, number, number] {
  const z = Math.max(0, Math.floor(zoom))
  const n = 2 ** z
  const x = Math.min(n - 1, Math.max(0, Math.floor(((lng + 180) / 360) * n)))
  const r = (lat * Math.PI) / 180
  const y = Math.min(n - 1, Math.max(0, Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n)))
  return [z, x, y]
}
