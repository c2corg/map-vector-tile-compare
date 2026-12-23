import { expect, test } from '@playwright/test'
import { fx, hashFor, renderedCounts, setup, waitForSides } from './helpers'

test('fixture URLs: both sides render with the generic style, the slider and the layer union', async ({ page }) => {
  const errors = await setup(page)
  await page.goto('/' + hashFor({ map: '13/45.93/6.88', a: fx('a.pmtiles'), b: fx('b.pmtiles') }))
  await waitForSides(page)
  await expect(page.locator('.maplibregl-compare')).toBeVisible()
  const rows = page.locator('#layers-list .layer-row')
  await expect(rows).toHaveCount(4)
  await expect(rows).toHaveText([/landcover/, /mountain/, /poi/, /transportation/])
  await expect(page.locator('#layers-list [data-layer="mountain"] .badge')).toHaveText('B only')
  const counts = await renderedCounts(page)
  expect(counts.A).toBeGreaterThan(5)
  expect(counts.B).toBeGreaterThan(5)
  await expect(page.locator('#chip-a')).toContainText('a.pmtiles')
  await expect(page.locator('#chip-b')).toContainText('b.pmtiles')
  expect(errors).toEqual([])
})

test('?demo=fixtures opens the synthetic fixtures; without demo.json the demo button is hidden', async ({ page }) => {
  await setup(page)
  await page.goto('/')
  await expect(page.locator('#welcome')).toBeVisible()
  await expect(page.locator('#welcome-demo')).toBeHidden()
  await expect(page.locator('#welcome-configure')).toBeVisible()
  await page.goto('about:blank')
  await page.goto('/?demo=fixtures')
  await waitForSides(page)
  await expect(page.locator('#welcome')).toBeHidden()
  expect(page.url()).toContain('a=http://localhost:4173/fixtures/a.pmtiles')
  // the view was fitted to the tiles' bounds
  const zoom = await page.evaluate(() =>
    (window as unknown as { __compareMaps: { A: { getZoom(): number } } }).__compareMaps.A.getZoom(),
  )
  expect(zoom).toBeGreaterThan(10)
  await page.locator('#presets-btn').click()
  await expect(page.locator('#preset-demo')).toHaveCount(0)
  await expect(page.locator('#preset-fixtures')).toBeVisible()
})

test('the demo: demo.json is validated, resolved against its own URL, and adds a sanitised attribution', async ({
  page,
}) => {
  await setup(page)
  // a stand-in demo.json pointing at the fixtures (the real demo data is never used here)
  await page.route('**/demo/demo.json', (route) =>
    route.fulfill({
      json: {
        v: 1,
        name: 'Fixture demo',
        attribution:
          '© <a href="https://www.openstreetmap.org/copyright" onclick="window.__pwned=1">OpenStreetMap contributors</a>' +
          '<img src=x onerror="window.__pwned=1"><a href="javascript:window.__pwned=1">evil</a>',
        a: { tiles: { kind: 'url', url: '../fixtures/a.pmtiles' }, label: 'before' },
        b: { tiles: { kind: 'url', url: '../fixtures/b.pmtiles' }, label: 'after' },
        mode: 'swipe',
        view: { zoom: 13, lat: 45.93, lng: 6.88 },
      },
    }),
  )
  await page.goto('/')
  await page.locator('#welcome-demo').click()
  await waitForSides(page)
  expect(page.url()).toContain('a=http://localhost:4173/fixtures/a.pmtiles')
  await expect(page.locator('#preset-name')).toHaveText('— Fixture demo')
  const attrib = page.locator('#map-b .maplibregl-ctrl-attrib-inner')
  const link = attrib.locator('a[href="https://www.openstreetmap.org/copyright"]')
  await expect(link).toHaveText('OpenStreetMap contributors')
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  expect(await link.getAttribute('onclick')).toBeNull()
  await expect(attrib.locator('img, a[href^="javascript"]')).toHaveCount(0)
  await expect(attrib).toContainText('evil')
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()
  // per side, and after a reload (the hash keeps the URLs): only B still shows demo tiles
  await page.goto('about:blank')
  await page.goto('/' + hashFor({ map: '13/45.93/6.88', a: fx('xyz/{z}/{x}/{y}.pbf'), b: fx('b.pmtiles') }))
  await waitForSides(page)
  await expect(page.locator('#map-b .maplibregl-ctrl-attrib-inner')).toContainText('OpenStreetMap contributors')
  await expect(page.locator('#map-a .maplibregl-ctrl-attrib-inner')).not.toContainText('OpenStreetMap')
})

test('legacy #z/lat/lon and ?pmtilesBaseUrl links still work', async ({ page }) => {
  await setup(page)
  await page.goto(
    `/?pmtilesBaseUrl=${encodeURIComponent(fx('a.pmtiles'))}&pmtilesAfterUrl=${encodeURIComponent(fx('b.pmtiles'))}#12.50/45.93/6.88`,
  )
  await waitForSides(page)
  const z = await page.evaluate(() =>
    (window as unknown as { __compareMaps: { A: { getZoom(): number } } }).__compareMaps.A.getZoom(),
  )
  expect(z).toBeCloseTo(12.5, 1)
  await expect(page.locator('#chip-b')).toContainText('b.pmtiles')
})
