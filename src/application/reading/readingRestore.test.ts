import { describe, expect, it } from 'vitest'
import { CHAPTER_ACCESS } from '../../domain/access/chapterAccess'
import { chapterSequence } from '../../domain/catalog/chapter'
import { bookId, chapterId } from '../../domain/catalog/identifiers'
import { DEFAULT_READER_PREFERENCES } from '../../domain/reading/readerPreferences'
import type { ContentBook, ContentRepository } from '../catalog/contentRepository'
import {
  MAX_READING_BACKUP_BYTES,
  readReadingBackupFile,
  type ReadingData,
} from './readingBackup'
import type { ReadingDataStore } from './readingDataStore'
import { ReadingBackupService } from './readingRestore'

const EARLY = '2026-12-01T00:00:00.000Z'
const LATE = '2026-12-20T00:00:00.000Z'

function book(id: string): ContentBook {
  return {
    book: { id: bookId(id), title: `書 ${id}`, authorName: '作者', categoryLabel: '分類' },
    description: '簡介',
    chapters: [
      ['1', CHAPTER_ACCESS.READABLE],
      ['2', CHAPTER_ACCESS.PREVIEW],
      ['3', CHAPTER_ACCESS.LOCKED],
    ].map(([number, access]) => ({
      id: chapterId(`${id}-${number}`),
      bookId: bookId(id),
      title: `第 ${number} 章`,
      sequence: chapterSequence(Number(number)),
      access: access as (typeof CHAPTER_ACCESS)[keyof typeof CHAPTER_ACCESS],
    })),
  }
}

const books = [
  book('a'),
  book('b'),
  ...Array.from({ length: 21 }, (_, index) => book(`r${index}`)),
]
const content: ContentRepository = {
  listBooks: () => books,
  getBook: (id) => books.find((candidate) => candidate.book.id === id),
  getChapterProse: () => ['第一段', '第二段'],
}

const EMPTY: ReadingData = {
  bookshelf: [],
  progress: [],
  recentReading: [],
  bookmarks: [],
  notes: [],
  preferences: DEFAULT_READER_PREFERENCES,
}

const place = (id: string, chapter: string, chapterProgress = 0, updatedAt?: string) => ({
  bookId: bookId(id),
  chapterId: chapterId(`${id}-${chapter}`),
  paragraphIndex: 0,
  chapterProgress,
  ...(updatedAt ? { updatedAt } : {}),
})
const note = (id: string, chapter: string, text: string) => ({
  bookId: bookId(id),
  chapterId: chapterId(`${id}-${chapter}`),
  content: text,
})

const FULL: ReadingData = {
  bookshelf: ['b', 'a'],
  progress: [place('a', '2', 0.6, LATE), place('b', '1', 0.1)],
  recentReading: ['a', 'b'],
  bookmarks: [place('a', '1', 0.3), place('b', '2')],
  notes: [note('a', '1', '第一行\n  第二行 😀 "引號"'), note('b', '1', '另一則')],
  preferences: { ...DEFAULT_READER_PREFERENCES, theme: 'dark', fontScale: 'large' },
}

function memoryStore(initial: ReadingData) {
  let data = initial
  const store: ReadingDataStore = {
    read: () => data,
    write: (next) => {
      data = next
      return { ok: true }
    },
  }
  return store
}

function service(initial: ReadingData) {
  const store = memoryStore(initial)
  return { store, backup: new ReadingBackupService(store, content, () => new Date(LATE)) }
}

const asFile = (text: string, size = text.length) => ({
  size,
  text: () => Promise.resolve(text),
})

async function openBackupOf(data: unknown) {
  const file = service(data as ReadingData).backup.createFile()
  const opened = await readReadingBackupFile(asFile(file.content))
  if (!opened.ok) throw new Error(opened.message)
  return opened.backup
}

const KEEP = { overwritePreferences: false }

describe('reading backup file', () => {
  it('names the file by date and holds every section but no chapter text', () => {
    const file = service(FULL).backup.createFile()

    expect(file.filename).toMatch(/^innovative-novels-reading-backup-2026-12-\d\d\.json$/)
    expect(file.mimeType).toBe('application/json')
    expect(JSON.parse(file.content)).toEqual({
      format: 'innovative-novels.reading-backup',
      version: 1,
      exportedAt: LATE,
      data: FULL,
    })
    expect(file.content).not.toContain('第一段')
  })

  const valid = JSON.parse(service(FULL).backup.createFile().content)

  it.each([
    ['broken JSON', '{"format":', /有效的 JSON/],
    ['a cut-off backup', JSON.stringify(valid).slice(0, -20), /有效的 JSON/],
    ['an empty file', '', /有效的 JSON/],
    ['a JSON array', '[]', /不是閱讀資料備份檔/],
    ['another kind of JSON file', '{"title":"草稿","chapters":[]}', /不是閱讀資料備份檔/],
    ['a newer version', JSON.stringify({ ...valid, version: 2 }), /不支援這個備份檔的版本/],
    ['no version', JSON.stringify({ ...valid, version: undefined }), /不支援這個備份檔的版本/],
    ['no data', JSON.stringify({ ...valid, data: null }), /內容不完整/],
    [
      'a missing section',
      JSON.stringify({ ...valid, data: { ...valid.data, notes: undefined } }),
      /內容不完整/,
    ],
  ])('refuses %s', async (_name, raw, message) => {
    expect(await readReadingBackupFile(asFile(raw))).toEqual({
      ok: false,
      message: expect.stringMatching(message),
    })
  })

  it('refuses a file over the size limit before reading it', async () => {
    let wasRead = false
    const result = await readReadingBackupFile({
      size: MAX_READING_BACKUP_BYTES + 1,
      text: async () => {
        wasRead = true
        return JSON.stringify(valid)
      },
    })

    expect(result).toEqual({ ok: false, message: expect.stringContaining('15 MB') })
    expect(wasRead).toBe(false)
    expect(
      (await readReadingBackupFile(asFile(JSON.stringify(valid), MAX_READING_BACKUP_BYTES))).ok,
    ).toBe(true)
  })

  it('reports a file the browser cannot read', async () => {
    expect(
      await readReadingBackupFile({ size: 1, text: () => Promise.reject(new Error('gone')) }),
    ).toEqual({ ok: false, message: expect.stringContaining('無法讀取') })
  })
})

describe('reading restore merge rules', () => {
  const cases: readonly {
    readonly name: string
    readonly local?: Partial<ReadingData>
    readonly backup: { readonly [Section in keyof ReadingData]?: unknown }
    readonly overwritePreferences?: boolean
    readonly counts: readonly [added: number, updated: number, skipped: number]
    readonly result: Partial<ReadingData>
    readonly reason?: RegExp
  }[] = [
    { name: 'an empty backup changes nothing', local: FULL, backup: {}, counts: [0, 0, 1], result: FULL, reason: /未勾選/ },
    {
      name: 'an empty backup into an empty device changes nothing',
      backup: {}, counts: [0, 0, 0], result: EMPTY,
    },
    {
      name: 'everything returns to an empty device',
      backup: FULL, overwritePreferences: true, counts: [10, 1, 0], result: FULL,
    },
    {
      name: 'preferences stay unless the reader opts in',
      backup: { preferences: FULL.preferences }, counts: [0, 0, 1],
      result: { preferences: DEFAULT_READER_PREFERENCES }, reason: /未勾選/,
    },
    {
      name: 'the bookshelf is a union that keeps local order first',
      local: { bookshelf: ['a'] }, backup: { bookshelf: ['b', 'a'] },
      counts: [1, 0, 0], result: { bookshelf: ['a', 'b'] },
    },
    {
      name: 'newer progress in the backup wins',
      local: { progress: [place('a', '1', 0.9, EARLY)] },
      backup: { progress: [place('a', '2', 0.1, LATE)] },
      counts: [0, 1, 0], result: { progress: [place('a', '2', 0.1, LATE)] },
    },
    {
      name: 'an old backup does not move progress back',
      local: { progress: [place('a', '1', 0.1, LATE)] },
      backup: { progress: [place('a', '2', 0.9, EARLY)] },
      counts: [0, 0, 1], result: { progress: [place('a', '1', 0.1, LATE)] }, reason: /沒有比較新/,
    },
    ...([
      ['the backup', LATE, undefined],
      ['this device', undefined, LATE],
      ['either side', undefined, undefined],
    ] as const).map(([side, localTime, backupTime]) => ({
      name: `progress without a time on ${side} keeps the local position`,
      local: { progress: [place('a', '1', 0.1, localTime)] },
      backup: { progress: [place('a', '2', 0.9, backupTime)] },
      counts: [0, 0, 1] as const,
      result: { progress: [place('a', '1', 0.1, localTime)] },
      reason: /沒有時間可比較/,
    })),
    {
      name: 'a time that is not a date counts as no time',
      local: { progress: [place('a', '1', 0.1, EARLY)] },
      backup: { progress: [place('a', '2', 0.9, 'tomorrow')] },
      counts: [0, 0, 1], result: { progress: [place('a', '1', 0.1, EARLY)] }, reason: /沒有時間可比較/,
    },
    {
      name: 'bookmarks are a union; one chapter keeps its local bookmark',
      local: { bookmarks: [place('a', '1', 0.2)] },
      backup: { bookmarks: [place('a', '1', 0.8), place('b', '1', 0.5)] },
      counts: [1, 0, 1],
      result: { bookmarks: [place('a', '1', 0.2), place('b', '1', 0.5)] }, reason: /保留本機書籤/,
    },
    {
      name: 'different notes on one chapter are both kept',
      local: { notes: [note('a', '1', '本機')] }, backup: { notes: [note('a', '1', '備份')] },
      counts: [0, 1, 0], result: { notes: [note('a', '1', '本機\n\n—— 還原的筆記 ——\n\n備份')] },
    },
    {
      name: 'a backup of already merged notes adds only the missing part',
      local: { notes: [note('a', '1', '備份')] },
      backup: { notes: [note('a', '1', '本機\n\n—— 還原的筆記 ——\n\n備份')] },
      counts: [0, 1, 0], result: { notes: [note('a', '1', '備份\n\n—— 還原的筆記 ——\n\n本機')] },
    },
    {
      name: 'a short note that only appears inside a longer one is still kept',
      local: { notes: [note('a', '1', '不好')] }, backup: { notes: [note('a', '1', '好')] },
      counts: [0, 1, 0], result: { notes: [note('a', '1', '不好\n\n—— 還原的筆記 ——\n\n好')] },
    },
    {
      name: 'recent reading keeps local order and the 20 book limit',
      local: { recentReading: Array.from({ length: 19 }, (_, index) => `r${index}`) },
      backup: { recentReading: ['r19', 'r0', 'r20'] },
      counts: [1, 0, 1],
      result: { recentReading: Array.from({ length: 20 }, (_, index) => `r${index}`) }, reason: /20 筆上限/,
    },
    {
      name: 'books no longer in the library are skipped and the rest restored',
      backup: {
        bookshelf: ['gone', 'a'], progress: [place('gone', '1', 0.5, LATE)], recentReading: ['gone'],
        bookmarks: [place('gone', '1')], notes: [note('gone', '1', '筆記')],
      },
      counts: [1, 0, 5], result: { ...EMPTY, bookshelf: ['a'] }, reason: /沒有這本書/,
    },
    {
      name: 'chapters no longer in the book are skipped',
      backup: { progress: [place('a', '9')], bookmarks: [place('a', '9')], notes: [note('a', '9', '筆記')] },
      counts: [0, 0, 3], result: EMPTY, reason: /沒有這一章/,
    },
    {
      name: 'chapters the reader may not open are skipped',
      backup: { progress: [place('a', '3')], bookmarks: [place('a', '3')], notes: [note('a', '3', '筆記')] },
      counts: [0, 0, 3], result: EMPTY, reason: /無法閱讀/,
    },
    {
      name: 'positions outside the chapter are skipped',
      backup: { progress: [place('a', '1', 1.5)], bookmarks: [{ ...place('a', '1'), paragraphIndex: 2 }] },
      counts: [0, 0, 2], result: EMPTY, reason: /超出這一章/,
    },
    {
      name: 'unreadable records are counted without losing the others',
      backup: {
        bookshelf: [7, '', 'a'], progress: [{ bookId: 'a' }], bookmarks: [null],
        notes: [note('a', '1', '   '), note('b', '1', '好')], preferences: { theme: 1 },
      },
      counts: [2, 0, 6], result: { ...EMPTY, bookshelf: ['a'], notes: [note('b', '1', '好')] }, reason: /格式錯誤/,
    },
    {
      name: 'local data about a book no longer in the library is left alone',
      local: { bookshelf: ['gone'], notes: [note('gone', '1', '舊筆記')] }, backup: { bookshelf: ['a'] },
      counts: [1, 0, 0], result: { bookshelf: ['gone', 'a'], notes: [note('gone', '1', '舊筆記')] },
    },
  ]

  it.each(cases)(
    '$name',
    async ({ local, backup: incoming, overwritePreferences = false, counts, result, reason }) => {
      const { store, backup } = service({ ...EMPTY, ...local })
      const before = store.read()
      const opened = await openBackupOf({ ...EMPTY, ...incoming })
      const options = { overwritePreferences }

      const preview = backup.preview(opened, options)
      expect(store.read()).toBe(before)

      const restored = backup.restore(opened, options)
      expect(restored).toEqual({ ok: true, plan: preview })
      const { added, updated, skipped } = preview.totals
      expect([added, updated, skipped]).toEqual(counts)
      expect(store.read()).toMatchObject(result)
      if (reason) {
        expect(preview.skipped.map((record) => record.reason).join()).toMatch(reason)
      }

      const again = backup.preview(opened, options)
      expect(again.totals).toMatchObject({ added: 0, updated: 0 })
      expect(again.next).toEqual(store.read())
    },
  )

  it('tells the reader which book and chapter was skipped', async () => {
    const opened = await openBackupOf({
      ...EMPTY,
      bookshelf: ['gone'],
      notes: [note('a', '3', '筆記')],
    })

    expect(service(EMPTY).backup.preview(opened, KEEP).skipped).toEqual([
      { section: '書架', title: 'gone', reason: '書庫裡已沒有這本書' },
      { section: '章節筆記', title: '書 a・第 3 章', reason: '這一章目前無法閱讀' },
    ])
  })
})
