import { expect, test } from '@playwright/test'
import { fx, hashFor, renderedIn, setup, waitForSides } from './helpers'

test('XYZ template without metadata: layers from the probe, with the "guessed" note', async ({ page }) => {
  await setup(page)
  await page.goto('/' + hashFor({ map: '12/45.93/6.88', a: fx('xyz/{z}/{x}/{y}.pbf'), b: fx('tilejson.json') }))
  await waitForSides(page)
  await expect(page.locator('#layers-origin')).toContainText('A: layers guessed from one tile at z12')
  await expect(page.locator('#layers-origin')).toContainText('B: layers from TileJSON')
  await expect(page.locator('#layers-origin button')).toHaveText('Re-scan layers here')
  expect(await renderedIn(page, 'A', 'poi')).toBeGreaterThan(0)
  expect(await renderedIn(page, 'B', 'poi')).toBeGreaterThan(0)
  // {z}/{x}/{y} stays readable in the URL (Q8)
  expect(page.url()).toContain('a=http://localhost:4173/fixtures/xyz/{z}/{x}/{y}.pbf')
  await page.locator('#chip-a').click()
  await expect(page.locator('#a-detected')).toHaveText('detected: XYZ · MVT · z0–14')
  await expect(page.locator('#b-detected')).toHaveText('detected: TileJSON · MVT · z0–12')
})

test('MLT PMTiles render on one side', async ({ page }) => {
  await setup(page)
  await page.goto('/' + hashFor({ map: '12/45.93/6.88', a: fx('a-mlt.pmtiles'), b: fx('a.pmtiles') }))
  await waitForSides(page)
  expect(await renderedIn(page, 'A', 'transportation')).toBeGreaterThan(0)
  expect(await renderedIn(page, 'A', 'landcover')).toBeGreaterThan(0)
  await page.locator('#chip-a').click()
  await expect(page.locator('#a-detected')).toContainText('PMTiles · MLT')
})

test('style URL: relative source URLs resolve against it, and the replace menu lists its vector sources', async ({
  page,
}) => {
  await setup(page)
  await page.goto(
    '/' +
      hashFor({
        map: '12/45.93/6.88',
        a: fx('a.pmtiles'),
        'a.style': fx('style-two-vector-sources.json'),
        b: fx('b.pmtiles'),
      }),
  )
  await waitForSides(page)
  // `extra` is ./tilejson.json, resolved next to the style; `openmaptiles` got side A's tiles
  const sources = await page.evaluate(
    () => (window as unknown as { __compareMaps: { A: import('maplibre-gl').Map } }).__compareMaps.A.getStyle().sources,
  )
  expect(sources.extra).toMatchObject({ url: 'http://localhost:4173/fixtures/tilejson.json' })
  expect(sources.openmaptiles).toMatchObject({ url: 'pmtiles://http://localhost:4173/fixtures/a.pmtiles' })
  expect(await renderedIn(page, 'A', 'transportation')).toBeGreaterThan(0)
  await page.locator('#chip-a').click()
  const options = page.locator('#a-replace option')
  await expect(options).toHaveText([
    'auto: openmaptiles',
    'none (style as is)',
    'openmaptiles (pmtiles)',
    'extra (./tilejson.json)',
  ])
})
