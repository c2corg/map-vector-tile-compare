import { expect, type Page } from '@playwright/test'

export const BASE = 'http://localhost:4173/'
export const fx = (name: string) => `${BASE}fixtures/${name}`

/**
 * Keeps tests offline and deterministic: glyph requests get an empty (valid) PBF, every other
 * request to a host other than localhost / 127.0.0.1 is aborted. Also hides the File System Access picker so the tests use
 * the <input type=file> fallback (the FSA picker cannot be automated). The real demo data
 * (demo/, present in dist/ after `npm run demo:fetch`) answers 404 unless `opts.demo`: tests use
 * the synthetic fixtures (`?demo=fixtures`) and never the demo data.
 */
export async function setup(page: Page, opts: { keepFsa?: boolean; demo?: boolean } = {}): Promise<string[]> {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.context().route(/^https?:\/\/(?!localhost[:/]|127\.0\.0\.1[:/])/, (route) => {
    const url = route.request().url()
    if (/\.pbf(\?|$)/.test(url) && /glyphs|fonts|\{?range|\d+-\d+\.pbf/.test(url))
      return route.fulfill({ status: 200, contentType: 'application/x-protobuf', body: Buffer.alloc(0) })
    return route.abort()
  })
  if (!opts.demo) await page.context().route('**/demo/**', (route) => route.fulfill({ status: 404, body: '' }))
  if (!opts.keepFsa) {
    await page.addInitScript(() => {
      // @ts-expect-error test-only override
      delete window.showOpenFilePicker
    })
  }
  await page.addInitScript(() => localStorage.setItem('mvtc:prefs', JSON.stringify({ lang: 'en' })))
  return errors
}

export function hashFor(params: Record<string, string>): string {
  return (
    '#' +
    Object.entries(params)
      .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
      .join('&')
  )
}

/** Waits until both sides are applied (ok or error) and both maps are idle. */
export async function waitForSides(page: Page, expected: 'ok' | 'any' = 'ok'): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const app = (window as unknown as { __app?: { sides: Record<string, { status: string }> } }).__app
          return app ? `${app.sides.A!.status}/${app.sides.B!.status}` : 'none'
        }),
      { timeout: 20_000 },
    )
    .toMatch(expected === 'ok' ? /^ok\/ok$/ : /^(ok|error)\/(ok|error)$/)
  await waitIdle(page)
}

export async function waitIdle(page: Page): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const m = (window as unknown as { __compareMaps?: Record<string, import('maplibre-gl').Map> }).__compareMaps
          if (!m) return false
          return [m.A!, m.B!].every((map) => map.loaded() && map.areTilesLoaded() && !map.isMoving())
        }),
      { timeout: 20_000 },
    )
    .toBe(true)
}

/** Rendered features per side: { A: n, B: n } */
export function renderedCounts(page: Page): Promise<Record<string, number>> {
  return page.evaluate(() => {
    const m = (window as unknown as { __compareMaps: Record<string, import('maplibre-gl').Map> }).__compareMaps
    return { A: m.A!.queryRenderedFeatures().length, B: m.B!.queryRenderedFeatures().length }
  })
}

/** Pixel position of a lng/lat on a side's map, in page coordinates. */
export function project(page: Page, side: 'A' | 'B', lngLat: [number, number]): Promise<{ x: number; y: number }> {
  return page.evaluate(
    ({ side, lngLat }) => {
      const m = (window as unknown as { __compareMaps: Record<string, import('maplibre-gl').Map> }).__compareMaps
      const map = m[side]!
      const p = map.project(lngLat)
      const r = map.getContainer().getBoundingClientRect()
      return { x: r.left + p.x, y: r.top + p.y }
    },
    { side, lngLat },
  )
}

export function statusLog(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as { __mvtcLog: () => string[] }).__mvtcLog())
}

/** Rendered features of one side whose source-layer is `layer`. */
export function renderedIn(page: Page, side: 'A' | 'B', layer: string): Promise<number> {
  return page.evaluate(
    ({ side, layer }) => {
      const m = (window as unknown as { __compareMaps: Record<string, import('maplibre-gl').Map> }).__compareMaps
      return m[side]!.queryRenderedFeatures().filter((f) => f.sourceLayer === layer).length
    },
    { side, layer },
  )
}

export const fixtureBytes = (name: string) =>
  import('node:fs').then((fs) => fs.readFileSync(new URL(`../../public/fixtures/${name}`, import.meta.url)))
