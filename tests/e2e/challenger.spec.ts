import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import jpeg from 'jpeg-js'

const creatorApi = /\/api\/sessions\/[^/?]+$/
const guestWrite = /\/api\/sessions\/[^/]+\/turns\/2$/
const red = [224, 36, 44]
const yellow = [224, 196, 36]
const blue = [36, 72, 224]
const green = [36, 208, 64]

async function uploadTurn(page: Page, colors: number[][]) {
  const slots = page.getByRole('region', { name: 'Photo slots' }).getByRole('button', { name: /^Frame / })
  await expect(slots).toHaveCount(colors.length)
  for (const [index, [r, g, b]] of colors.entries()) {
    const data = Buffer.alloc(96 * 64 * 4).fill(Buffer.from([r, g, b, 255]))
    // The black edges must be cropped out of the normalized square.
    for (let y = 0; y < 64; y++) {
      data.fill(Buffer.from([0, 0, 0, 255]), y * 96 * 4, (y * 96 + 16) * 4)
      data.fill(Buffer.from([0, 0, 0, 255]), (y * 96 + 80) * 4, (y + 1) * 96 * 4)
    }
    await slots.nth(index).click()
    await page.locator('input[type=file]').setInputFiles({
      name: 'fixture.jpg', mimeType: 'image/jpeg', buffer: jpeg.encode({ data, width: 96, height: 64 }).data,
    })
    await expect(slots.nth(index)).toContainText('Ready')
  }
}

async function submit(page: Page) {
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Submit photos' }).click()
}

test('private links remain usable when storage and clipboard access are denied', async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => { throw new DOMException('Storage blocked', 'SecurityError') }
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async () => { throw new DOMException('Clipboard blocked', 'NotAllowedError') } },
    })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Set up capture' }).click()
  await uploadTurn(page, [red])
  await submit(page)
  await expect(page.getByText('This device could not save access.')).toBeVisible()
  const privateLink = await page.getByLabel('Your private return link').inputValue()
  const copy = page.getByRole('button', { name: 'Copy private link' })
  await copy.click()
  await expect(copy).toBeFocused()
  await expect(page.getByText('Could not copy automatically. Select and copy the link shown.')).toBeVisible()
  await page.goto(privateLink)
  await expect(page.getByText('1 of 2 people finished.')).toBeVisible()
})

test('creator recovers the same committed start after the response is lost and the page reloads', async ({ page }) => {
  let committed: { url: string; authorization: string; expiresAt: string } | undefined
  await page.route(creatorApi, async route => {
    if (route.request().method() === 'PUT') {
      const response = await route.fetch({ maxRetries: 0 })
      expect(response.status()).toBe(200)
      const status = await response.json()
      committed = {
        url: route.request().url(), authorization: route.request().headers().authorization, expiresAt: status.expiresAt,
      }
    }
    // Drop both the committed write response and the automatic status recovery.
    await route.abort('connectionreset')
  })

  await page.goto('/')
  await page.getByRole('button', { name: 'Set up capture' }).click()
  await uploadTurn(page, [red])
  await submit(page)
  await expect(page.getByRole('alert')).toContainText('Could not reach the booth')
  expect(committed).toBeDefined()

  await page.unroute(creatorApi)
  await page.reload()
  const recovery = page.waitForResponse(response => response.url() === committed!.url)
  await page.getByRole('button', { name: 'Resume pending start' }).click()
  const response = await recovery
  expect(response.request().method()).toBe('GET')
  expect(response.request().headers().authorization).toBe(committed!.authorization)
  expect(response.status()).toBe(200)
  expect(await response.json()).toMatchObject({ submittedTurns: 1, expiresAt: committed!.expiresAt })
  await expect(page.getByText('1 of 2 people finished.')).toBeVisible()
  const id = new URL(committed!.url).pathname.split('/').at(-1)
  const token = committed!.authorization.slice('Bearer '.length)
  await expect(page.getByLabel('Your private return link')).toHaveValue(`${new URL(committed!.url).origin}/#return/${id}/${token}`)
  await expect(page.getByLabel('Share this invite')).toBeVisible()
})

test('one shot per person forms a single row, even with competing guests', async ({ page, context, browser, baseURL }) => {
  await page.goto('/')
  await expect(page.getByLabel('Photos per person')).toHaveValue('1')
  await page.getByRole('button', { name: 'Set up capture' }).click()
  await uploadTurn(page, [red])
  await submit(page)
  const inviteField = page.getByLabel('Share this invite')
  await expect(inviteField).toBeVisible()
  const invite = await inviteField.inputValue()

  const guests = await Promise.all([browser.newContext({ baseURL }), browser.newContext({ baseURL })])
  try {
    const bothWrites = Promise.withResolvers<void>()
    let arrived = 0
    const pages = await Promise.all(guests.map(context => context.newPage()))
    const candidates = [blue, green]
    const statuses = await Promise.all(pages.map(async (guest, index) => {
      await guest.goto(invite)
      await uploadTurn(guest, [candidates[index]])
      await guest.route(guestWrite, async route => {
        if (++arrived === 2) bothWrites.resolve()
        await bothWrites.promise
        await route.continue()
      })
      const response = guest.waitForResponse(value => guestWrite.test(value.url()) && value.request().method() === 'PUT')
      await submit(guest)
      return (await response).status()
    }))
    expect(statuses.toSorted()).toEqual([200, 409])
    const winner = statuses.indexOf(200)
    const loser = pages[1 - winner]
    await expect(loser.getByRole('alert')).toHaveText('This invite has already been used.')
    await loser.reload()
    await expect(loser.getByRole('alert')).toHaveText('This invite has already been used.')
    await expect(loser.getByRole('button', { name: 'Start camera' })).toHaveCount(0)
    await expect(loser.getByRole('button', { name: 'Submit photos' })).toHaveCount(0)
    await expect(loser.getByLabel('Your private return link')).toHaveCount(0)

    const winnerLink = pages[winner].getByLabel('Your private return link')
    await expect(winnerLink).toBeVisible()
    const winnerReturn = await guests[winner].newPage()
    await winnerReturn.goto(await winnerLink.inputValue())
    await expect(winnerReturn.getByRole('link', { name: 'Download JPEG' })).toBeVisible()
    await expect(winnerReturn.getByLabel('Share this invite')).toHaveCount(0)

    const creatorLink = await page.getByLabel('Your private return link').inputValue()
    const creatorReturn = await context.newPage()
    await creatorReturn.goto(creatorLink)
    await expect(creatorReturn.getByText('2 of 2 people finished.')).toBeVisible()
    const downloaded = creatorReturn.waitForEvent('download')
    await creatorReturn.getByRole('link', { name: 'Download JPEG' }).click()
    const download = await downloaded
    expect(download.suggestedFilename()).toBe('monopic-collage.jpg')
    const collage = jpeg.decode(await readFile(await download.path()))
    expect([collage.width, collage.height]).toEqual([2048, 1024])
    for (const [column, color] of [red, candidates[winner]].entries()) {
      for (const x of [32, 992]) {
        const offset = (512 * collage.width + column * 1024 + x) * 4
        for (const [channel, value] of color.entries()) expect(Math.abs(collage.data[offset + channel] - value)).toBeLessThan(12)
      }
    }
  } finally {
    await Promise.all(guests.map(context => context.close()))
  }
})

test('a creator whose first write never reached the relay can recapture after reload with the original setup and credentials', async ({ page }) => {
  const writes: { url: string; authorization: string }[] = []
  await page.route(creatorApi, async route => {
    const request = route.request()
    if (request.method() !== 'PUT') return route.continue()
    writes.push({ url: request.url(), authorization: request.headers().authorization })
    if (writes.length === 1) return route.abort('connectionreset')
    await route.continue()
  })

  await page.goto('/')
  await page.getByLabel('Photos per person').selectOption('2')
  await page.getByRole('button', { name: 'Set up capture' }).click()
  await uploadTurn(page, [red, yellow])
  await submit(page)
  await expect(page.getByRole('alert')).toContainText('Could not reach the booth')
  expect(writes).toHaveLength(1)

  await page.reload()
  await page.getByRole('button', { name: 'Resume pending start' }).click()
  await expect(page.getByRole('alert')).toContainText('No submitted photos were found.')
  await expect(page.getByText('0 / 2 FRAMES READY')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Submit photos' })).toBeDisabled()
  await uploadTurn(page, [blue, green])
  const saved = page.waitForResponse(response => response.url() === writes[0].url && response.request().method() === 'PUT')
  await submit(page)
  const response = await saved
  expect(response.status()).toBe(200)
  expect(await response.json()).toMatchObject({ people: 2, photosPerPerson: 2, submittedTurns: 1 })
  await expect(page.getByLabel('Share this invite')).toBeVisible()
  expect(writes).toHaveLength(2)
  expect(writes[1]).toEqual(writes[0])
})

test('a local 429 preserves the draft and retries with the same creator credentials', async ({ page }) => {
  const writes: { url: string; authorization: string }[] = []
  await page.route(creatorApi, async route => {
    const request = route.request()
    if (request.method() !== 'PUT') return route.continue()
    writes.push({ url: request.url(), authorization: request.headers().authorization })
    if (writes.length === 1) return route.fulfill({ status: 429, body: 'Too many requests' })
    await route.continue()
  })

  await page.goto('/')
  await page.getByRole('button', { name: 'Set up capture' }).click()
  await uploadTurn(page, [red])
  const checked = page.waitForResponse(response => creatorApi.test(response.url()) && response.request().method() === 'GET')
  await submit(page)
  expect((await checked).status()).toBe(404)
  await expect(page.getByRole('alert')).toHaveText('Too many requests. Give it a moment and try again.')
  await expect(page.getByRole('img', { name: 'Frame 1 square crop' })).toBeVisible()
  await expect(page.getByText('1 / 1 FRAMES READY')).toBeVisible()
  await submit(page)
  await expect(page.getByText('1 of 2 people finished.')).toBeVisible()
  expect(writes).toHaveLength(2)
  expect(writes[1]).toEqual(writes[0])
})
