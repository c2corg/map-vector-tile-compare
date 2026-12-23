import { expect, test } from '@playwright/test'
import { fx, hashFor, project, setup, waitForSides } from './helpers'

test('clicking the XSS POI shows its name as literal text', async ({ page }) => {
  await setup(page)
  let dialogs = 0
  page.on('dialog', (d) => {
    dialogs++
    void d.dismiss()
  })
  await page.goto('/' + hashFor({ map: '13/45.93/6.88', a: fx('a.pmtiles'), b: fx('b.pmtiles') }))
  await waitForSides(page)
  const p = await project(page, 'B', [6.905, 45.935])
  await page.mouse.click(p.x, p.y)
  const popup = page.locator('.maplibregl-popup-content')
  await expect(popup).toBeVisible()
  await expect(popup).toContainText('<img src=x onerror=alert(1)>')
  await expect(popup.locator('img')).toHaveCount(0)
  await expect(popup).toContainText('poi')
  await expect(popup.locator('.popup-header')).toContainText('tile 13/')
  expect(dialogs).toBe(0)
  await page.keyboard.press('Escape')
})

test('empty spot: "(no feature here)"', async ({ page }) => {
  await setup(page)
  await page.goto('/' + hashFor({ map: '13/45.93/6.88', a: fx('a.pmtiles'), b: fx('b.pmtiles') }))
  await waitForSides(page)
  // an empty spot on the left (A) half, between the fixture's features
  const p = await project(page, 'A', [6.858, 45.947])
  await page.mouse.click(p.x, p.y)
  await expect(page.locator('.maplibregl-popup-content')).toContainText('(no feature here)')
})
