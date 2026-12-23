import { expect, test } from '@playwright/test'
import { writePmtiles } from '../../tools/pmtiles-writer'
import { fx, hashFor, setup, statusLog, waitForSides } from './helpers'
import { startTileServer } from './tile-server'

/** Waits for a status-log line matching `re` (the failure message shows the whole log). */
const hasLog = async (page: import('@playwright/test').Page, re: RegExp) =>
  expect
    .poll(
      async () => {
        const log = await statusLog(page)
        return log.some((l) => re.test(l)) ? 'found' : log.join('\n')
      },
      { timeout: 15_000 },
    )
    .toBe('found')

test('server without Range support (fr message)', async ({ page }) => {
  await setup(page)
  await page.route('**/fixtures/norange.pmtiles', (route) =>
    route.fulfill({ status: 200, body: Buffer.alloc(20000), headers: { 'content-length': '20000' } }),
  )
  await page.goto('/' + hashFor({ lang: 'fr', a: fx('norange.pmtiles'), b: fx('b.pmtiles') }))
  await waitForSides(page, 'any')
  await hasLog(page, /\[A\] Le serveur ignore les requêtes HTTP Range/)
  await expect(page.locator('#chip-a')).toHaveAttribute('data-status', 'error')
  await page.locator('#chip-a').click()
  await expect(page.locator('#a-messages')).toContainText('npx http-server --cors')
})

test('server without Range support (en message)', async ({ page }) => {
  await setup(page)
  await page.route('**/fixtures/norange.pmtiles', (route) =>
    route.fulfill({ status: 200, body: Buffer.alloc(20000), headers: { 'content-length': '20000' } }),
  )
  await page.goto('/' + hashFor({ a: fx('norange.pmtiles'), b: fx('b.pmtiles') }))
  await waitForSides(page, 'any')
  await hasLog(page, /\[A\] Server ignores HTTP Range requests, required for PMTiles/)
})

test('CORS failure', async ({ page }) => {
  await setup(page)
  const server = await startTileServer({ cors: false })
  try {
    await page.goto('/' + hashFor({ a: `${server.origin}/a.pmtiles`, b: fx('b.pmtiles') }))
    await page.locator('#trust-load').click()
    await waitForSides(page, 'any')
    await hasLog(page, /\[A\] Blocked by CORS: the server must send Access-Control-Allow-Origin/)
  } finally {
    await server.close()
  }
})

test('HTTP 404', async ({ page }) => {
  await setup(page)
  await page.goto('/' + hashFor({ a: fx('missing.pmtiles'), b: fx('b.pmtiles') }))
  await waitForSides(page, 'any')
  await hasLog(page, /\[A\] HTTP 404 for localhost:4173\/…\/missing\.pmtiles/)
  await expect(page.locator('#chip-b')).toHaveAttribute('data-status', 'ok')
})

test('not a PMTiles file, raster tiles', async ({ page }) => {
  await setup(page)
  await page.goto('/#map=12/45.93/6.88')
  await page.locator('#welcome-configure').click()
  await page.locator('#a-tiles-file').check()
  await page.locator('#a-tiles-file-input').setInputFiles({
    name: 'x.pmtiles',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('not pmtiles at all'),
  })
  const raster = writePmtiles([{ z: 0, x: 0, y: 0, data: new Uint8Array([0x89, 0x50, 0x4e, 0x47]) }], {
    tileType: 2,
    bounds: [-180, -85, 180, 85],
    center: [0, 0, 0],
    metadata: {},
  })
  await page.locator('#b-tiles-file').check()
  await page
    .locator('#b-tiles-file-input')
    .setInputFiles({ name: 'r.pmtiles', mimeType: 'application/octet-stream', buffer: Buffer.from(raster) })
  await page.locator('#apply-both').click()
  await expect(page.locator('#a-messages')).toContainText('Not a PMTiles v3 archive')
  await expect(page.locator('#b-messages')).toContainText('Raster tiles are not supported')
})

test('invalid style: inline errors and "Load anyway"', async ({ page }) => {
  await setup(page)
  const style = {
    version: 8,
    sources: { openmaptiles: { type: 'vector', url: 'pmtiles://REPLACE_ME' } },
    layers: [
      {
        id: 'roads',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        paint: { 'line-color': '#c00' },
      },
      { id: 'too-deep', type: 'line', source: 'openmaptiles', 'source-layer': 'poi', minzoom: 30 },
    ],
  }
  await page.route('**/fixtures/bad-style.json', (route) => route.fulfill({ json: style }))
  await page.goto(
    '/' + hashFor({ map: '12/45.93/6.88', a: fx('a.pmtiles'), b: fx('b.pmtiles'), 'b.style': fx('bad-style.json') }),
  )
  await waitForSides(page, 'any')
  await page.locator('#chip-b').click()
  await expect(page.locator('#b-messages')).toContainText('Invalid style: layers[1].minzoom')
  await page.locator('#b-load-anyway').click()
  await waitForSides(page)
  await expect(page.locator('#b-load-anyway')).toHaveCount(0)
})

test('style without vector source', async ({ page }) => {
  await setup(page)
  await page.route('**/fixtures/novector.json', (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background' }] } }),
  )
  await page.goto('/' + hashFor({ a: fx('a.pmtiles'), 'a.style': fx('novector.json'), b: fx('b.pmtiles') }))
  await waitForSides(page, 'any')
  await hasLog(page, /\[A\] This style has no vector source; choose 'none \(as is\)'/)
})

test('runtime glyph errors are grouped per side', async ({ page }) => {
  await setup(page)
  const style = {
    version: 8,
    glyphs: './missing-glyphs/{fontstack}/{range}.pbf',
    sources: { openmaptiles: { type: 'vector', url: 'pmtiles://REPLACE_ME' } },
    layers: [
      {
        id: 'labels',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'poi',
        layout: { 'text-field': ['get', 'name'], 'text-font': ['Open Sans Regular'] },
      },
    ],
  }
  await page.route('**/fixtures/glyph-style.json', (route) => route.fulfill({ json: style }))
  await page.goto(
    '/' + hashFor({ map: '12/45.93/6.88', a: fx('a.pmtiles'), b: fx('b.pmtiles'), 'b.style': fx('glyph-style.json') }),
  )
  await waitForSides(page)
  await hasLog(page, /^warn: \[B\] glyphs: 2 failed requests \(HTTP 404\)$/)
  const lines = (await statusLog(page)).filter((l) => /glyphs: /.test(l))
  expect(lines).toHaveLength(1)
})

test('WebGL unavailable: full-page message', async ({ page }) => {
  await setup(page)
  await page.addInitScript(() => {
    const orig = HTMLCanvasElement.prototype.getContext
    // @ts-expect-error test override
    HTMLCanvasElement.prototype.getContext = function (type: string, ...rest: unknown[]) {
      return /webgl/.test(type) ? null : orig.call(this, type, ...(rest as []))
    }
  })
  await page.goto('/')
  await expect(page.locator('[role="alert"]')).toContainText('WebGL is not available')
})
