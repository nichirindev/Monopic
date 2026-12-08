import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import jpeg from 'jpeg-js'

const red = [224, 36, 44]
const blue = [36, 72, 224]
const green = [36, 208, 64]
const yellow = [224, 196, 36]
const columns = [
  [red, yellow, [152, 64, 28], [220, 36, 152]],
  [blue, green, [44, 182, 196], [136, 32, 216]],
  [[216, 216, 216], [34, 34, 34], [122, 122, 122], [232, 112, 20]],
]

function photo([r, g, b]: number[]) {
  const data = Buffer.alloc(96 * 64 * 4).fill(Buffer.from([r, g, b, 255]))
  return { name: 'fixture.jpg', mimeType: 'image/jpeg', buffer: jpeg.encode({ data, width: 96, height: 64 }).data }
}

async function contribute(page: Page, colors: number[][]) {
  await expect(page.getByRole('button', { name: /^Frame / })).toHaveCount(colors.length)
  const submit = page.getByRole('button', { name: 'Submit photos' })
  await expect(submit).toBeDisabled()
  for (let i = 0; i < colors.length; i++) {
    await page.getByRole('button', { name: new RegExp(`Frame 0${i + 1}`) }).click()
    await page.locator('input[type=file]').setInputFiles(photo(colors[i]))
    await expect(page.getByText(`${i + 1} / ${colors.length} FRAMES READY`, { exact: true })).toBeVisible()
    if (i + 1 < colors.length) await expect(submit).toBeDisabled()
  }
  page.once('dialog', dialog => dialog.accept())
  await submit.click()
  await expect(page.getByLabel('Your private return link')).toBeVisible()
  return page.getByLabel('Your private return link').inputValue()
}

test('three mobile contributors each take four shots and download the same 4 × 3 grid', async ({ browser, baseURL }) => {
  const options = { baseURL, viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true }
  const alice = await browser.newContext(options)
  const bob = await browser.newContext(options)
  const charlie = await browser.newContext(options)
  const scrollWidth = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth)
  try {
    const start = await alice.newPage()
    await start.goto('/')
    await start.getByLabel('People').selectOption('3')
    const photos = start.getByLabel('Photos per person')
    await expect(photos.locator('option')).toHaveText(['1 photo', '2 photos', '3 photos', '4 photos'])
    await photos.selectOption('4')
    await expect(start.getByText('4 × 3 GRID · 12 PHOTOS')).toBeVisible()
    await start.getByRole('button', { name: 'Set up capture' }).click()
    const aliceReturn = await contribute(start, columns[0])
    const bobInvite = await start.getByLabel('Share this invite').inputValue()
    expect(await scrollWidth(start)).toBe(320)
    await start.close()

    const middle = await bob.newPage()
    await middle.goto(bobInvite)
    await expect(middle.getByLabel('Photos per person')).toHaveCount(0)
    const bobReturn = await contribute(middle, columns[1])
    const charlieInvite = await middle.getByLabel('Share this invite').inputValue()
    await middle.close()

    const saved = await alice.newPage()
    await saved.goto(aliceReturn)
    await expect(saved.getByLabel('Share this invite')).toHaveValue(charlieInvite)
    await saved.close()

    const last = await charlie.newPage()
    await last.goto(charlieInvite)
    const charlieReturn = await contribute(last, columns[2])
    await last.close()

    const downloads = []
    for (const [context, link] of [[alice, aliceReturn], [bob, bobReturn], [charlie, charlieReturn]] as const) {
      const page = await context.newPage()
      await page.goto(link)
      await expect(page.getByRole('heading', { name: 'Your collage' })).toBeVisible()
      const preview = page.getByRole('img', { name: 'Completed collage: 4 rows by 3 columns' })
      await expect(preview).toBeVisible()
      await expect.poll(() => preview.evaluate(element => (element as HTMLImageElement).naturalWidth)).toBe(3072)
      expect(await scrollWidth(page)).toBe(320)
      const downloaded = page.waitForEvent('download')
      await page.getByRole('link', { name: 'Download JPEG' }).click()
      const download = await downloaded
      expect(download.suggestedFilename()).toBe('monopic-collage.jpg')
      downloads.push(await readFile(await download.path()))
    }
    expect(downloads[1].equals(downloads[0])).toBe(true)
    expect(downloads[2].equals(downloads[0])).toBe(true)
    const collage = jpeg.decode(downloads[0])
    expect([collage.width, collage.height]).toEqual([3072, 4096])
    for (const [column, colors] of columns.entries()) for (const [row, expected] of colors.entries()) {
      const offset = ((row * 1024 + 512) * collage.width + column * 1024 + 512) * 4
      for (const [channel, value] of expected.entries()) expect(Math.abs(collage.data[offset + channel] - value)).toBeLessThan(12)
    }
  } finally {
    await Promise.all([alice.close(), bob.close(), charlie.close()])
  }
})
