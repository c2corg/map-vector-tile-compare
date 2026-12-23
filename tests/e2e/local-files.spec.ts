import { expect, test } from '@playwright/test'
import { fixtureBytes, renderedIn, setup, waitForSides } from './helpers'

test('two local files with the same name render distinctly (no protocol cache collision)', async ({ page }) => {
  await setup(page)
  await page.goto('/#map=11.5/45.93/6.88')
  await page.locator('#welcome-configure').click()
  await expect(page.locator('#drawer')).toBeVisible()
  for (const [k, fixture] of [
    ['a', 'a.pmtiles'],
    ['b', 'b.pmtiles'],
  ] as const) {
    await page.locator(`#${k}-tiles-file`).check()
    await page.locator(`#${k}-tiles-file-input`).setInputFiles({
      name: 'base.pmtiles',
      mimeType: 'application/octet-stream',
      buffer: await fixtureBytes(fixture),
    })
    await expect(page.locator(`#${k}-tiles-file-name`)).toContainText('base.pmtiles')
  }
  await page.locator('#apply-both').click()
  await waitForSides(page)
  await expect(page.locator('#chip-a')).toContainText('base.pmtiles')
  await expect(page.locator('#layers-list [data-layer="mountain"] .badge')).toHaveText('B only')
  expect(await renderedIn(page, 'A', 'mountain')).toBe(0)
  expect(await renderedIn(page, 'B', 'mountain')).toBeGreaterThan(0)
  // local files never reach the URL: only a name hint
  expect(decodeURIComponent(page.url())).toContain('a=file:base.pmtiles')
  await expect(page.locator('#a-detected')).toContainText('PMTiles · MVT · z0–12')
})
