import { expect, test } from '@playwright/test'
import { fx, hashFor, setup, waitForSides } from './helpers'

test('diff: B only = POI 110 + peak 401, A only = line 205', async ({ page }) => {
  await setup(page)
  await page.goto('/' + hashFor({ map: '11.5/45.93/6.88', a: fx('a.pmtiles'), b: fx('b.pmtiles') }))
  await waitForSides(page)
  await page.locator('#diff-toggle').check()
  const count = page.locator('#diff-count')
  await expect(count).toHaveAttribute('data-b-only', '2')
  await expect(count).toContainText('2 only in B')
  const ids = await page.evaluate(() => {
    const app = (window as unknown as { __app: { lastDiff: { bOnly: { properties: { osm_id: number } }[] } } }).__app
    return app.lastDiff.bOnly.map((f) => f.properties.osm_id).sort()
  })
  expect(ids).toEqual([110, 401])
  await page.locator('#diff-direction').selectOption('a-only')
  await expect(count).toHaveAttribute('data-a-only', '1')
  await expect(count).toContainText('1 only in A')
  await page.locator('#diff-direction').selectOption('both')
  await expect(count).toContainText('2 only in B, 1 only in A')
  expect(page.url()).toContain('diff=both')
  await page.locator('#diff-toggle').uncheck()
  await expect(count).toHaveText('')
})
