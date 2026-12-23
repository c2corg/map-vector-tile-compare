import { expect, test } from '@playwright/test'
import { fx, hashFor, project, setup, waitForSides } from './helpers'

test('keyboard shortcuts', async ({ page }) => {
  await setup(page)
  await page.goto('/' + hashFor({ map: '13/45.93/6.88', a: fx('a.pmtiles'), b: fx('b.pmtiles') }))
  await waitForSides(page)
  await page.locator('#map-wrap').click({ position: { x: 5, y: 5 } })
  const mode = page.locator('#map-wrap')
  await page.keyboard.press('d')
  await expect(mode).toHaveAttribute('data-mode', 'side-by-side')
  await page.keyboard.press('b')
  await expect(mode).toHaveAttribute('data-mode', 'blink')
  await page.keyboard.press('s')
  await expect(mode).toHaveAttribute('data-mode', 'swipe')
  await page.keyboard.press('i')
  await expect(page.locator('#diff-toggle')).toBeChecked()
  await page.keyboard.press('i')
  await expect(page.locator('#diff-toggle')).not.toBeChecked()
  await page.keyboard.press('2')
  await expect(page.locator('#zoom-label')).toHaveText('z11.00')
  await page.keyboard.press('x')
  await expect(page.locator('#chip-a')).toContainText('b.pmtiles')
  await page.keyboard.press('?')
  await expect(page.locator('#dialog')).toContainText('Keyboard shortcuts')
  await page.keyboard.press('Escape')
  await expect(page.locator('#dialog')).not.toBeVisible()
  // shortcuts are off while typing
  await page.locator('#layers-filter').fill('d')
  await expect(mode).toHaveAttribute('data-mode', 'swipe')
})

test('drawer closes with Esc and focus returns to the chip; Esc closes the popup', async ({ page }) => {
  await setup(page)
  await page.goto('/' + hashFor({ map: '13/45.93/6.88', a: fx('a.pmtiles'), b: fx('b.pmtiles') }))
  await waitForSides(page)
  await page.locator('#chip-b').click()
  await expect(page.locator('#drawer')).toBeVisible()
  await expect(page.locator('#drawer [data-side="B"] input:checked').first()).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.locator('#drawer')).toBeHidden()
  await expect(page.locator('#chip-b')).toBeFocused()
  const p = await project(page, 'B', [6.905, 45.935])
  await page.mouse.click(p.x, p.y)
  await expect(page.locator('.maplibregl-popup')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.maplibregl-popup')).toHaveCount(0)
})

test('Tab reaches every control of the bar, the panel and the status line', async ({ page }) => {
  await setup(page)
  await page.goto('/' + hashFor({ map: '13/45.93/6.88', a: fx('a.pmtiles'), b: fx('b.pmtiles') }))
  await waitForSides(page)
  await page.locator('#about-btn').focus()
  const seen = new Set<string>()
  for (let i = 0; i < 60; i++) {
    const id = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null
      return (
        el?.id || el?.dataset?.z || el?.dataset?.lang || (el as HTMLInputElement | null)?.value || el?.tagName || ''
      )
    })
    seen.add(id)
    await page.keyboard.press('Tab')
  }
  for (const id of [
    'about-btn',
    'chip-a',
    'swap-btn',
    'chip-b',
    '10',
    'diff-toggle',
    'diff-direction',
    'diff-options-btn',
    'share-btn',
    'presets-btn',
    'fr',
    'layers-all',
    'layers-filter',
    'status',
  ])
    expect([...seen], id).toContain(id)
})
