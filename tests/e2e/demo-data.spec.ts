/**
 * Optional smoke test of the real demo data (Chamonix, ODbL). It runs only after
 * `npm run demo:fetch` (public/demo/ is copied into dist/ by the build); every other spec uses the
 * synthetic fixtures.
 */
import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import { renderedCounts, setup, waitForSides } from './helpers'

const present = fs.existsSync(new URL('../../public/demo/demo.json', import.meta.url))

test.skip(!present, 'no public/demo/demo.json (run npm run demo:fetch)')

test('the real demo opens with the OpenStreetMap attribution', async ({ page }) => {
  const errors = await setup(page, { demo: true })
  await page.goto('/')
  await page.locator('#welcome-demo').click()
  await waitForSides(page)
  expect(page.url()).toContain('a=http://localhost:4173/demo/base.pmtiles')
  const counts = await renderedCounts(page)
  expect(counts.A).toBeGreaterThan(0)
  expect(counts.B).toBeGreaterThan(0)
  await expect(
    page.locator('#map-a .maplibregl-ctrl-attrib-inner a[href="https://www.openstreetmap.org/copyright"]'),
  ).toHaveText('OpenStreetMap contributors')
  expect(errors).toEqual([])
})
