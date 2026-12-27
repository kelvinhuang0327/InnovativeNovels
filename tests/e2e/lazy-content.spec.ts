import { test, expect, type Page, type Route } from '@playwright/test'

// Requests must reach page.route instead of being answered by the service worker.
test.use({ serviceWorkers: 'block' })

const BOOK_FILES = '**/assets/book-*.json'

const openBook = async (page: Page, index = 0) => {
  await page.locator('article.book-card').nth(index).getByRole('button', { name: '查看書籍' }).click()
  await page.getByRole('button', { name: '開始閱讀' }).click()
}

/** Holds back matching requests until they are released. */
async function holdRequests(page: Page, pattern: string) {
  const held: Route[] = []
  let released = false
  await page.route(pattern, async (route) => {
    if (released) return route.continue()
    held.push(route)
  })
  return {
    held,
    release: async () => {
      released = true
      await Promise.all(held.splice(0).map((route) => route.continue()))
    },
  }
}

test('the first load fetches no book, and opening one shows a loading message until it arrives', async ({ page }) => {
  const requested: string[] = []
  page.on('request', (request) => requested.push(new URL(request.url()).pathname))
  const books = await holdRequests(page, BOOK_FILES)

  await page.goto('/', { waitUntil: 'networkidle' })
  await expect(page.locator('article.book-card').first()).toBeVisible()
  expect(requested.filter((path) => /book-.*\.json$|AuthoringPreviewScreen/.test(path))).toEqual([])

  await openBook(page)
  await expect(page.getByRole('status').filter({ hasText: '正在載入' })).toBeVisible()
  await expect(page.getByTestId('chapter-prose')).toHaveCount(0)

  await books.release()
  await expect(page.getByRole('region', { name: '閱讀器' })).toBeVisible()
  await expect(page.getByTestId('chapter-prose').first()).toBeVisible()
  await expect(page.getByText('正在載入')).toHaveCount(0)
  expect(requested.filter((path) => /book-.*\.json$/.test(path))).toHaveLength(1)
})

test('a failed book can be retried once the network is back', async ({ page }) => {
  await page.goto('/')
  await page.route(BOOK_FILES, (route) => route.abort())
  await openBook(page)
  await expect(page.getByRole('alert')).toContainText('無法載入')

  await page.getByRole('button', { name: '重試' }).click()
  await expect(page.getByRole('button', { name: '重新整理 App' })).toBeVisible()

  await page.unroute(BOOK_FILES)
  await page.getByRole('button', { name: '重試' }).click()
  await expect(page.getByTestId('chapter-prose').first()).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('switching books quickly never shows the first book', async ({ page }) => {
  const slow = await holdRequests(page, '**/assets/book-tide-city-*.json')
  await page.goto('/')
  await openBook(page, 0)
  await expect(page.getByText('正在載入《潮汐之城》')).toBeVisible()
  await page.getByRole('button', { name: '返回作品' }).click()
  await page.getByRole('button', { name: '返回書庫' }).click()

  await openBook(page, 1)
  const heading = page.getByRole('heading', { level: 1 })
  await expect(page.getByTestId('chapter-prose').first()).toBeVisible()
  const secondBookChapter = await heading.textContent()
  const secondBookProse = await page.getByTestId('chapter-prose').first().textContent()

  const arrived = page.waitForResponse('**/assets/book-tide-city-*.json')
  await slow.release()
  await (await arrived).finished()
  await expect(heading).toHaveText(secondBookChapter!)
  await expect(page.getByTestId('chapter-prose').first()).toHaveText(secondBookProse!)
})

test('reopening the app paints the last position first, never the catalog or the chapter start', async ({ page }) => {
  await page.goto('/')
  await openBook(page)
  await expect(page.getByTestId('chapter-prose').first()).toBeVisible()
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight / 2))
  const savedProgress = () =>
    page.evaluate(() => {
      const state = JSON.parse(localStorage.getItem('innovative-novels:reading-state:v1') ?? '{}')
      return state.positions?.['book-tide-city']?.chapterProgress ?? 0
    })
  await expect.poll(savedProgress).toBeGreaterThan(0.2)
  const progress = await savedProgress()

  // A resize observer runs after every animation callback and right before the
  // paint, so it sees exactly what each frame puts on the screen.
  await page.addInitScript(() => {
    const painted: { reader: boolean; catalog: boolean; y: number }[] = []
    Object.assign(window, { painted })
    let probe: HTMLElement | undefined
    const eachFrame = () => {
      if (!probe && document.body) {
        probe = document.createElement('div')
        probe.style.cssText = 'position:fixed;top:0;left:0;height:1px;width:1px;visibility:hidden'
        document.body.append(probe)
        new ResizeObserver(() =>
          painted.push({
            reader: document.querySelector('[data-testid="chapter-prose"]') !== null,
            catalog: document.querySelector('.book-card') !== null,
            y: window.scrollY,
          }),
        ).observe(probe)
      } else if (probe) {
        probe.style.width = probe.style.width === '1px' ? '2px' : '1px'
      }
      requestAnimationFrame(eachFrame)
    }
    requestAnimationFrame(eachFrame)
  })
  const books = await holdRequests(page, BOOK_FILES)
  await page.reload()
  await expect(page.getByText('正在載入《潮汐之城》')).toBeVisible()
  await books.release()
  await expect(page.getByTestId('chapter-prose').first()).toBeAttached()

  type Frame = { reader: boolean; catalog: boolean; y: number }
  const frames = () => page.evaluate(() => (window as unknown as { painted: Frame[] }).painted)
  await expect.poll(async () => (await frames()).filter(({ reader }) => reader).length).toBeGreaterThan(3)
  const painted = await frames()
  expect(painted.filter(({ catalog }) => catalog)).toEqual([])
  expect(painted.filter(({ reader, y }) => reader && y === 0)).toEqual([])
  expect(Math.abs((await savedProgress()) - progress)).toBeLessThan(0.05)
})
