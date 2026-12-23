import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import { fixtureBytes, fx, hashFor, setup, statusLog, waitForSides } from './helpers'

async function open(page: Page, hash: string) {
  await page.goto('about:blank')
  await page.goto('/' + hash)
}

test('recent list: reload restores the last comparison, one click restores an older one', async ({ page }) => {
  await setup(page)
  await open(page, hashFor({ map: '12/45.93/6.88', a: fx('a.pmtiles'), b: fx('b.pmtiles') }))
  await waitForSides(page)
  await open(
    page,
    hashFor({ map: '13/45.93/6.88', a: fx('a.pmtiles'), b: fx('b.pmtiles'), 'b.style': 'example:cartes-app-outdoors' }),
  )
  await waitForSides(page)
  await page.waitForTimeout(300) // recent + last are written asynchronously
  await open(page, '')
  await waitForSides(page)
  await expect(page.locator('#chip-b')).toContainText('cartes-app-outdoors')
  await page.locator('#presets-btn').click()
  const items = page.locator('#presets-menu .recent-item button.main')
  await expect(items).toHaveCount(2)
  await expect(items.nth(0)).toHaveText('a.pmtiles · generic ⇄ b.pmtiles · cartes-app-outdoors')
  await items.nth(1).click()
  await waitForSides(page)
  await expect(page.locator('#chip-b')).toContainText('b.pmtiles · generic')
  expect(page.url()).toContain('b.style=generic')
})

test('presets: save, export, delete, import', async ({ page }) => {
  await setup(page)
  page.on('dialog', (d) => void d.accept('Chamonix test'))
  await open(page, hashFor({ map: '12/45.93/6.88', a: fx('a.pmtiles'), b: fx('b.pmtiles') }))
  await waitForSides(page)
  await page.locator('#presets-btn').click()
  await page.locator('#preset-save').click()
  await expect(page.locator('#presets-menu .preset-item button.main')).toHaveText(['Chamonix test'])
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#preset-export').click()])
  const exported = fs.readFileSync((await download.path())!, 'utf8')
  expect(JSON.parse(exported).presets[0]).toMatchObject({
    name: 'Chamonix test',
    config: { a: { tiles: { url: fx('a.pmtiles') } } },
  })
  await page.locator('#presets-menu .preset-delete').click()
  await expect(page.locator('#presets-menu .preset-item')).toHaveCount(0)
  await page
    .locator('#presets-import-input')
    .setInputFiles({ name: 'p.json', mimeType: 'application/json', buffer: Buffer.from(exported) })
  await expect.poll(async () => (await statusLog(page)).includes('info: 1 preset(s) imported')).toBe(true)
  await page.locator('#presets-btn').click()
  const preset = page.locator('#presets-menu .preset-item button.main')
  await expect(preset).toHaveText(['Chamonix test'])
  // opening a preset shows its name next to the title
  await open(page, '#map=10/0/0')
  await page.locator('#presets-btn').click()
  await page.locator('#presets-menu .preset-item button.main').click()
  await waitForSides(page)
  await expect(page.locator('#preset-name')).toHaveText('— Chamonix test')
})

test('local files after a reload: the style comes back from IndexedDB, tiles ask to be picked again', async ({
  page,
}) => {
  await setup(page)
  await open(page, hashFor({ map: '12/45.93/6.88', b: fx('b.pmtiles') }))
  await page.locator('#chip-a').click()
  await page.locator('#a-tiles-file').check()
  await page.locator('#a-tiles-file-input').setInputFiles({
    name: 'base.pmtiles',
    mimeType: 'application/octet-stream',
    buffer: await fixtureBytes('a.pmtiles'),
  })
  await page.locator('#b-style-file').check()
  await page.locator('#b-style-file-input').setInputFiles({
    name: 'mystyle.json',
    mimeType: 'application/json',
    buffer: await fixtureBytes('style-relative-glyphs.json'),
  })
  await page.locator('#apply-both').click()
  await waitForSides(page)
  await page.waitForTimeout(300)

  await open(page, '')
  await waitForSides(page, 'any')
  await expect(page.locator('#chip-b')).toHaveAttribute('data-status', 'ok')
  await expect(page.locator('#chip-b')).toContainText('mystyle.json')
  await expect(page.locator('#chip-a')).toHaveAttribute('data-status', 'error')
  await expect(page.locator('#drawer')).toBeVisible()
  await expect(page.locator('#a-tiles-pick-again')).toContainText(/Pick base\.pmtiles again \(16\.\d KB, modified /)
  // a different file than the saved one: warn, but load it
  await page.locator('#a-tiles-file-input').setInputFiles({
    name: 'base.pmtiles',
    mimeType: 'application/octet-stream',
    buffer: await fixtureBytes('b.pmtiles'),
  })
  await expect(page.locator('#a-messages')).toContainText('different file than saved (size')
  await page.locator('#a-apply').click()
  await waitForSides(page)
})
