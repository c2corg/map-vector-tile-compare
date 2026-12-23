import { expect, test } from '@playwright/test'
import { fixtureBytes, fx, hashFor, renderedIn, setup, statusLog, waitForSides } from './helpers'

test('cartes.app example + local style with relative glyphs: rendered, with warnings', async ({ page }) => {
  await setup(page)
  const consoleErrors: string[] = []
  page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()))
  await page.goto(
    '/' +
      hashFor({
        map: '13/45.93/6.88',
        a: fx('a.pmtiles'),
        'a.style': 'example:cartes-app-outdoors',
        b: fx('b.pmtiles'),
        'b.style': 'example:cartes-app-outdoors',
      }),
  )
  await waitForSides(page)
  expect(await renderedIn(page, 'A', 'transportation')).toBeGreaterThan(0)
  const log = await statusLog(page)
  expect(log.some((l) => /sources skipped \(custom protocols .*dem-shared:\/\//.test(l))).toBe(true)
  // no flood: custom protocols are stripped before MapLibre sees them
  expect(consoleErrors.filter((e) => /dem-shared|dem-contour/.test(e))).toEqual([])

  // side B: a local style whose glyphs are relative to the file
  await page.locator('#chip-b').click()
  await page.locator('#b-style-file').check()
  await page.locator('#b-style-file-input').setInputFiles({
    name: 'style-relative-glyphs.json',
    mimeType: 'application/json',
    buffer: await fixtureBytes('style-relative-glyphs.json'),
  })
  await expect(page.locator('#b-replace')).toBeVisible()
  await page.locator('#b-apply').click()
  await waitForSides(page)
  expect(await renderedIn(page, 'B', 'poi')).toBeGreaterThan(0)
  await expect(page.locator('#b-messages')).toContainText('fallback fonts')
  await expect(page.locator('#b-messages')).toContainText('icons missing')
  expect((await statusLog(page)).some((l) => /\[B\] glyphs relative to the file/.test(l))).toBe(true)
  await expect(page.locator('#chip-b')).toContainText('style-relative-glyphs.json')
})

test('a style with properties newer than MapLibre is sanitized', async ({ page }) => {
  await setup(page)
  await page.goto(
    '/' +
      hashFor({
        map: '13/45.93/6.88',
        a: fx('a.pmtiles'),
        'a.style': fx('style-newer-props.json'),
        b: fx('b.pmtiles'),
      }),
  )
  await waitForSides(page)
  expect(
    (await statusLog(page)).some((l) => /Removed 1 properties unknown to MapLibre .*line-future-glow-radius/.test(l)),
  ).toBe(true)
  expect(await renderedIn(page, 'A', 'transportation')).toBeGreaterThan(0)
})
