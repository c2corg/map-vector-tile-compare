import { expect, test, type Page } from '@playwright/test'
import { fx, hashFor, project, setup, waitForSides, waitIdle } from './helpers'

const view = (page: Page) =>
  page.evaluate(() => {
    const m = (window as unknown as { __compareMaps: Record<string, import('maplibre-gl').Map> }).__compareMaps
    return [m.A!, m.B!].map((map) =>
      [map.getZoom().toFixed(3), map.getCenter().lng.toFixed(5), map.getCenter().lat.toFixed(5)].join('/'),
    )
  })
const resources = (page: Page) => page.evaluate(() => performance.getEntriesByType('resource').length)
const widths = (page: Page) =>
  page.evaluate(() => {
    const m = (window as unknown as { __compareMaps: Record<string, import('maplibre-gl').Map> }).__compareMaps
    return [m.A!, m.B!].map((map) => Math.round(map.getContainer().getBoundingClientRect().width))
  })

test('swipe → side-by-side → blink → swap, view preserved, no tile reload on swap', async ({ page }) => {
  await setup(page)
  await page.addInitScript(() => performance.setResourceTimingBufferSize(5000))
  await page.goto('/' + hashFor({ map: '13/45.93/6.88', a: fx('a.pmtiles'), b: fx('b.pmtiles') }))
  await waitForSides(page)
  const v0 = await view(page)

  await page.locator('input[name="mode"][value="side-by-side"]').check()
  await waitIdle(page)
  const [wa, wb] = await widths(page)
  expect(Math.abs(wa! - wb!)).toBeLessThan(3)
  expect(wa).toBeLessThan(600)
  await expect(page.locator('.maplibregl-compare')).toHaveCount(0)
  // synchronised moves
  await page.evaluate(() =>
    (window as unknown as { __compareMaps: { A: import('maplibre-gl').Map } }).__compareMaps.A.jumpTo({ zoom: 12.5 }),
  )
  expect((await view(page))[1]).toMatch(/^12\.500\//)
  // ghost cursor on the other map
  const p = await project(page, 'A', [6.88, 45.93])
  await page.mouse.move(p.x, p.y)
  await expect(page.locator('#ghost-cursor')).toBeVisible()

  await page.locator('input[name="mode"][value="blink"]').check()
  await expect(page.locator('#map-wrap')).toHaveAttribute('data-blink', 'A')
  await expect(page.locator('#blink-auto')).toBeVisible()
  await page.locator('#map-wrap').click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('Space')
  await expect(page.locator('#map-wrap')).toHaveAttribute('data-blink', 'B')
  await expect(page.locator('#blink-label')).toHaveText('B')

  await page.locator('input[name="mode"][value="swipe"]').check()
  await page.evaluate(() =>
    (window as unknown as { __compareMaps: { A: import('maplibre-gl').Map } }).__compareMaps.A.jumpTo({ zoom: 13 }),
  )
  await waitIdle(page)
  const slider = await page.locator('.maplibregl-compare').getAttribute('style')
  const before = await resources(page)
  const vBefore = await view(page)
  await page.locator('#swap-btn').click()
  await page.waitForTimeout(800)
  expect(await resources(page)).toBe(before)
  expect(await view(page)).toEqual(vBefore)
  expect(vBefore[0]).toBe(v0[0])
  expect(await page.locator('.maplibregl-compare').getAttribute('style')).toBe(slider)
  await expect(page.locator('#chip-a')).toContainText('b.pmtiles')
  await expect(page.locator('#chip-b')).toContainText('a.pmtiles')
  await expect(page.locator('#layers-list [data-layer="mountain"] .badge')).toHaveText('A only')
  expect(page.url()).toContain('a=http://localhost:4173/fixtures/b.pmtiles')
})

test('B = A copies the config of A', async ({ page }) => {
  await setup(page)
  await page.goto('/' + hashFor({ map: '13/45.93/6.88', a: fx('a.pmtiles'), b: fx('b.pmtiles') }))
  await waitForSides(page)
  await page.locator('#chip-a').click()
  await page.locator('#drawer-copy').click()
  await expect(page.locator('#chip-b')).toContainText('a.pmtiles')
  await waitForSides(page)
  await expect(page.locator('#layers-list .badge')).toHaveCount(0)
})
