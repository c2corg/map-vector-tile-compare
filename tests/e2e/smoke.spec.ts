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

test('empty start screen opens the demo', async ({ page }) => {
  await setup(page)
  await page.goto('/')
  await expect(page.locator('#welcome')).toBeVisible()
  await page.locator('#welcome-demo').click()
  await waitForSides(page)
  await expect(page.locator('#welcome')).toBeHidden()
  expect(page.url()).toContain('a=http://localhost:4173/fixtures/a.pmtiles')
  // the view was fitted to the tiles' bounds
  const zoom = await page.evaluate(() =>
    (window as unknown as { __compareMaps: { A: { getZoom(): number } } }).__compareMaps.A.getZoom(),
  )
  expect(zoom).toBeGreaterThan(10)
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
