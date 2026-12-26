import { test, expect } from '@playwright/test'
import { readdirSync, readFileSync } from 'node:fs'
import { startProductionOrigin } from './support/productionOrigin'

test.describe('Journey 8 — Offline / PWA Service Worker', () => {
  test('cached reader reloads from its service worker while its origin is unavailable', async ({ page, context, browserName }) => {
    const origin = await startProductionOrigin()
    try {
      await page.goto(origin.url)
      await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
      await page.reload()
      await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true)

      await page.locator('article.book-card').first().getByRole('button', { name: '查看書籍' }).click()
      await page.getByRole('button', { name: /閱讀本章|開始試閱|開始閱讀/ }).first().click()
      await expect(page.getByRole('region', { name: '閱讀器' })).toBeVisible()
      const chapterTitle = await page.getByRole('heading', { level: 1 }).textContent()
      const previousDocument = await page.evaluate(() => performance.timeOrigin)

      // This removes the actual network source for every engine, without mocking responses.
      await origin.stop()
      await expect(fetch(origin.url, { signal: AbortSignal.timeout(2000) })).rejects.toThrow()
      // Pinned WebKit1.63 rejects service-worker navigation under setOffline (upstream #42775).
      // Its gate is origin unavailability; Chromium additionally tests offline emulation.
      if (browserName === 'chromium') {
        await context.setOffline(true)
        expect(await page.evaluate(() => navigator.onLine)).toBe(false)
      }
      const response = await page.reload()
      expect(response?.status()).toBe(200)
      expect(response?.fromServiceWorker()).toBe(true)
      await expect.poll(() => page.evaluate(() => performance.timeOrigin)).not.toBe(previousDocument)
      await expect(page.getByRole('region', { name: '閱讀器' })).toBeVisible()
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(chapterTitle!)
      await expect(page.getByTestId('chapter-prose').first()).toBeVisible()
    } finally {
      await context.setOffline(false)
      await origin.stop()
    }
  })

  const booksDir = new URL('../../src/infrastructure/content/books/', import.meta.url)
  const books = readdirSync(booksDir)
    .map((file) => JSON.parse(readFileSync(new URL(file, booksDir), 'utf8')))
    .map(({ title, chapters }) => {
      const [first] = [...chapters].sort((left, right) => left.sequence - right.sequence)
      return { title: title as string, chapter: first.title as string, opening: first.prose[0] as string }
    })

  for (const visit of ['first visit', 'installed app'] as const) {
    test(`${visit}: every book opens offline without having been opened before`, async ({ page, context, browserName }) => {
      const origin = await startProductionOrigin()
      try {
        await page.goto(origin.url)
        await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
        if (visit === 'installed app') {
          await page.reload()
          await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true)
        }

        await origin.stop()
        if (browserName === 'chromium') await context.setOffline(true)

        for (const book of books) {
          const card = page.locator('article.book-card').filter({
            has: page.getByRole('heading', { level: 3, name: book.title, exact: true }),
          })
          await card.getByRole('button', { name: '查看書籍' }).click()
          await page.getByRole('button', { name: '開始閱讀' }).click()
          await expect(page.getByRole('heading', { level: 1, name: book.chapter, exact: true })).toBeVisible()
          await expect(page.getByTestId('chapter-prose').first()).toHaveText(book.opening)
          await page.getByRole('button', { name: '返回作品' }).first().click()
          await page.getByRole('button', { name: '返回書庫' }).click()
        }
      } finally {
        await context.setOffline(false)
        await origin.stop()
      }
    })
  }
})
