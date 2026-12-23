import { expect, test } from '@playwright/test'
import { fixtureBytes, fx, hashFor, setup, statusLog, waitForSides } from './helpers'
import { startTileServer } from './tile-server'

test.use({ permissions: ['clipboard-read', 'clipboard-write'] })

const clipboard = (page: import('@playwright/test').Page) => page.evaluate(() => navigator.clipboard.readText())
const config = (page: import('@playwright/test').Page) =>
  page.evaluate(() => {
    const app = (window as unknown as { __app: { config: { view?: unknown } } }).__app
    const { view: _view, ...rest } = app.config
    return JSON.parse(JSON.stringify(rest))
  })

test('copy link → open it in a new page → same config', async ({ page, context }) => {
  await setup(page)
  await page.goto(
    '/' +
      hashFor({
        map: '12/45.93/6.88',
        a: fx('a.pmtiles'),
        b: fx('b.pmtiles'),
        'b.style': 'example:cartes-app-outdoors',
        mode: 'side-by-side',
      }),
  )
  await waitForSides(page)
  await page.locator('#diff-toggle').check()
  await page.locator('#layers-list [data-layer="landcover"] input').uncheck()
  await page.locator('#share-btn').click()
  await expect.poll(async () => (await statusLog(page)).includes('info: Link copied')).toBe(true)
  const url = await clipboard(page)
  expect(url).toContain('hide=landcover')
  expect(url).toContain('diff=b-only')
  const expected = await config(page)

  const other = await context.newPage()
  await setup(other)
  await other.goto(url)
  await waitForSides(other)
  expect(await config(other)).toEqual(expected)
  await expect(other.locator('input[name="mode"][value="side-by-side"]')).toBeChecked()
})

test('a local-file side: the dialog warns, the receiver is asked to pick the file', async ({ page, context }) => {
  await setup(page)
  await page.goto('/' + hashFor({ map: '12/45.93/6.88', b: fx('b.pmtiles') }))
  await page.locator('#chip-a').click()
  await page.locator('#a-tiles-file').check()
  await page.locator('#a-tiles-file-input').setInputFiles({
    name: 'base.pmtiles',
    mimeType: 'application/octet-stream',
    buffer: await fixtureBytes('a.pmtiles'),
  })
  await page.locator('#a-apply').click()
  await waitForSides(page)
  await page.locator('#share-btn').click()
  const dialog = page.locator('#dialog')
  await expect(dialog).toContainText('Side A uses a local file (base.pmtiles)')
  await dialog.locator('button', { hasText: 'Cancel' }).click()
  await page.locator('#share-btn').click()
  await dialog.locator('button', { hasText: 'Copy anyway' }).click()
  const url = await clipboard(page)
  expect(url).toContain('a=file:base.pmtiles')

  const other = await context.newPage()
  await setup(other)
  await other.goto(url)
  await expect(other.locator('#drawer')).toBeVisible()
  await expect(other.locator('#a-tiles-pick-again')).toContainText('Pick base.pmtiles again')
  await expect(other.locator('#chip-a')).toHaveAttribute('data-status', 'error')
  await expect(other.locator('#chip-b')).toHaveAttribute('data-status', 'ok')
})

test('share link with unknown hosts: trust banner', async ({ page }) => {
  await setup(page)
  const server = await startTileServer({ cors: true })
  test.info().attach('origin', { body: server.origin })
  const url = '/' + hashFor({ a: `${server.origin}/a.pmtiles`, b: fx('b.pmtiles') })
  await page.goto(url)
  await expect(page.locator('#trust-banner')).toContainText(`This link loads data from: ${server.origin.slice(7)}`)
  await page.locator('#trust-cancel').click()
  await expect(page.locator('#welcome')).toBeVisible()
  // Cancel drops the config from the hash: open the link again
  await page.goto('about:blank')
  await page.goto(url)
  await page.locator('#trust-load').click()
  await waitForSides(page)
  await page.reload()
  await waitForSides(page)
  await expect(page.locator('#trust-banner')).toBeHidden()
  await server.close()
})
