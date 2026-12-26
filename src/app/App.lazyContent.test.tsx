import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StaticContentRepository } from '../infrastructure/content/staticContentRepository'
import {
  ACTIVE_READER_SESSION_STORAGE_KEY,
  LocalStorageActiveReaderSessionRepository,
} from '../infrastructure/persistence/localStorageActiveReaderSessionRepository'
import { LocalStorageBookShelfRepository } from '../infrastructure/persistence/localStorageBookShelfRepository'
import { LocalStorageChapterBookmarksRepository } from '../infrastructure/persistence/localStorageChapterBookmarksRepository'
import {
  LocalStorageReadingStateRepository,
  READING_STATE_STORAGE_KEY,
} from '../infrastructure/persistence/localStorageReadingStateRepository'
import { LocalStorageRecentReadingRepository } from '../infrastructure/persistence/localStorageRecentReadingRepository'
import { readBookFile } from '../test/bookFiles'
import App from './App'

const TIDE_CITY = './books/book-tide-city.json'
const FROST_IMMORTAL = './books/book-frost-immortal.json'
const TIDE_CITY_PROSE =
  '清晨的第一道潮聲穿過港口時，澄夏在門縫下發現一封帶著鹽晶的信。'

/** Book files that arrive, or fail, only when the test says so. */
function createSlowBookFiles() {
  const waiting = new Map<string, { arrive: () => void; fail: () => void }[]>()
  const settle = async (bookPath: string, how: 'arrive' | 'fail') => {
    const requests = waiting.get(bookPath) ?? []
    waiting.delete(bookPath)
    expect(requests.length, bookPath).toBeGreaterThan(0)
    await act(async () => requests.forEach((request) => request[how]()))
  }

  return {
    read: vi.fn(
      (bookPath: string) =>
        new Promise<unknown>((resolve, reject) => {
          waiting.set(bookPath, [
            ...(waiting.get(bookPath) ?? []),
            {
              arrive: () => resolve(readBookFile(bookPath)),
              fail: () => reject(new TypeError('Failed to fetch')),
            },
          ])
        }),
    ),
    arrive: (bookPath: string) => settle(bookPath, 'arrive'),
    fail: (bookPath: string) => settle(bookPath, 'fail'),
  }
}

function renderApp(files: ReturnType<typeof createSlowBookFiles>) {
  const storage = window.localStorage
  return render(
    <StrictMode>
      <App
        dependencies={{
          contentRepository: new StaticContentRepository(files.read),
          readingStateRepository: new LocalStorageReadingStateRepository(storage),
          bookShelfRepository: new LocalStorageBookShelfRepository(storage),
          recentReadingRepository: new LocalStorageRecentReadingRepository(storage),
          chapterBookmarksRepository: new LocalStorageChapterBookmarksRepository(storage),
          activeReaderSessionRepository:
            new LocalStorageActiveReaderSessionRepository(storage),
        }}
      />
    </StrictMode>,
  )
}

const click = (name: string | RegExp, index = 0) =>
  fireEvent.click(screen.getAllByRole('button', { name })[index])
const pending = () => screen.queryByText(/^正在載入/)
const prose = () => screen.queryAllByTestId('chapter-prose')

function saveReadingSession() {
  const saved = JSON.stringify({
    schemaVersion: 2,
    positions: {
      'book-tide-city': {
        bookId: 'book-tide-city',
        chapterId: 'chapter-lighthouse-watch',
        chapterProgress: 0.6,
      },
    },
  })
  window.localStorage.setItem(READING_STATE_STORAGE_KEY, saved)
  window.localStorage.setItem(
    ACTIVE_READER_SESSION_STORAGE_KEY,
    JSON.stringify({ schemaVersion: 1, activeBookId: 'book-tide-city' }),
  )
  return saved
}

describe('opening a book whose prose is not loaded yet', () => {
  beforeEach(() => window.localStorage.clear())
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('shows the catalog without any book file and loads one book when it is opened', async () => {
    const files = createSlowBookFiles()
    renderApp(files)
    expect(files.read).not.toHaveBeenCalled()

    click('查看書籍')
    expect(files.read.mock.calls).toEqual([[TIDE_CITY]])
    click('開始閱讀')
    expect(pending()).toHaveTextContent('正在載入《潮汐之城》第一章：潮聲來信…')
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument()

    await files.arrive(TIDE_CITY)
    expect(screen.getByRole('heading', { name: '第一章：潮聲來信' })).toBeInTheDocument()
    expect(screen.getByText(TIDE_CITY_PROSE)).toBeInTheDocument()
    expect(files.read).toHaveBeenCalledTimes(1)

    click('下一章')
    expect(prose().length).toBeGreaterThan(0)
    expect(files.read).toHaveBeenCalledTimes(1)
  })

  it('opens at once when the book page had time to load it', async () => {
    const files = createSlowBookFiles()
    renderApp(files)
    click('查看書籍')
    await files.arrive(TIDE_CITY)
    click('開始閱讀')

    expect(pending()).not.toBeInTheDocument()
    expect(screen.getByText(TIDE_CITY_PROSE)).toBeInTheDocument()
  })

  it('offers a retry after a failure, then a way to reload the app', async () => {
    const files = createSlowBookFiles()
    renderApp(files)
    click('查看書籍')
    await files.fail(TIDE_CITY)
    expect(screen.getByRole('heading', { name: '潮汐之城' })).toBeInTheDocument()

    click('開始閱讀')
    await files.fail(TIDE_CITY)
    expect(screen.getByRole('alert')).toHaveTextContent(
      '無法載入《潮汐之城》第一章：潮聲來信。',
    )
    expect(screen.queryByRole('button', { name: '重新整理 App' })).not.toBeInTheDocument()
    expect(window.localStorage.getItem(READING_STATE_STORAGE_KEY)).toBeNull()

    click('重試')
    expect(pending()).toBeInTheDocument()
    await files.fail(TIDE_CITY)
    expect(screen.getByRole('button', { name: '重新整理 App' })).toBeInTheDocument()

    click('重試')
    await files.arrive(TIDE_CITY)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByText(TIDE_CITY_PROSE)).toBeInTheDocument()
  })

  it.each([
    ['the first book arrives last', [FROST_IMMORTAL, TIDE_CITY]],
    ['the first book arrives first', [TIDE_CITY, FROST_IMMORTAL]],
  ])('shows only the second book after switching quickly, when %s', async (_, order) => {
    const files = createSlowBookFiles()
    renderApp(files)
    click('查看書籍', 0)
    click('開始閱讀')
    click('返回作品')
    click('返回書庫')
    click('查看書籍', 1)
    click('開始閱讀')
    expect(pending()).toHaveTextContent('《霜劍仙途》')

    for (const bookPath of order) {
      await files.arrive(bookPath)
      expect(screen.queryByText(TIDE_CITY_PROSE)).not.toBeInTheDocument()
      expect(prose().length > 0).toBe(bookPath === FROST_IMMORTAL || order[0] === FROST_IMMORTAL)
    }
    const saved = JSON.parse(
      window.localStorage.getItem(READING_STATE_STORAGE_KEY) ?? '{}',
    )
    expect(Object.keys(saved.positions)).toEqual(['book-frost-immortal'])
  })

  it('returns to the last position without showing another screen or the chapter start', async () => {
    saveReadingSession()
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) =>
      frames.push(callback),
    )
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const scrollTo = vi.fn()
    vi.stubGlobal('scrollTo', scrollTo)

    const files = createSlowBookFiles()
    renderApp(files)
    expect(pending()).toHaveTextContent('正在載入《潮汐之城》第二章')
    expect(screen.queryByRole('heading', { name: '探索故事' })).not.toBeInTheDocument()
    expect(frames).toHaveLength(0)

    await files.arrive(TIDE_CITY)
    expect(screen.getByRole('heading', { name: /^第二章/ })).toBeInTheDocument()
    expect(screen.getByText(/^已恢復上次閱讀：第二章/)).toBeInTheDocument()
    // Scrolling back waits for the first frame and never goes to the top first.
    expect(scrollTo).not.toHaveBeenCalled()
    expect(frames.length).toBeGreaterThan(0)
    const positions = JSON.parse(
      window.localStorage.getItem(READING_STATE_STORAGE_KEY) ?? '{}',
    ).positions
    expect(positions['book-tide-city']).toMatchObject({
      chapterId: 'chapter-lighthouse-watch',
      chapterProgress: 0.6,
    })
  })

  it('keeps the saved position when the last book cannot be loaded', async () => {
    const saved = saveReadingSession()
    const files = createSlowBookFiles()
    renderApp(files)
    await files.fail(TIDE_CITY)
    expect(screen.getByRole('alert')).toBeInTheDocument()

    click('返回作品')
    expect(screen.getByText('本章進度 60%')).toBeInTheDocument()
    expect(window.localStorage.getItem(READING_STATE_STORAGE_KEY)).toBe(saved)

    click(/^繼續閱讀/)
    await files.arrive(TIDE_CITY)
    expect(screen.getByRole('heading', { name: /^第二章/ })).toBeInTheDocument()
  })

  it('waits for every book before showing the authoring screen, with a retry', async () => {
    let online = false
    const contentRepository = new StaticContentRepository((bookPath) =>
      online || bookPath !== FROST_IMMORTAL
        ? readBookFile(bookPath)
        : Promise.reject(new TypeError('Failed to fetch')),
    )
    render(
      <App
        dependencies={{
          contentRepository,
          readingStateRepository: new LocalStorageReadingStateRepository(
            window.localStorage,
          ),
        }}
      />,
    )
    click('開啟創作預覽')
    expect(pending()).toHaveTextContent('正在載入創作預覽…')
    expect(await screen.findByRole('alert')).toHaveTextContent('無法載入創作預覽')

    online = true
    click('重試')
    expect(await screen.findByLabelText('故事前提')).toBeInTheDocument()
    expect(
      contentRepository
        .listBooks()
        .every(({ book }) => contentRepository.deferredProse.isLoaded(book.id)),
    ).toBe(true)

    click('返回閱讀目錄')
    click('開啟創作預覽')
    expect(screen.getByLabelText('故事前提')).toBeInTheDocument()
  })
})
