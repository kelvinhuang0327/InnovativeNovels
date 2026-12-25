import { describe, expect, it } from 'vitest'
import {
  parseReadingBackup,
  type ReadingData,
} from '../../application/reading/readingBackup'
import { ReadingBackupService } from '../../application/reading/readingRestore'
import { StaticContentRepository } from '../content/staticContentRepository'
import { LocalStorageReadingDataStore } from './localStorageReadingDataStore'
import { ResilientBrowserStorage } from './resilientBrowserStorage'

/** Real key/value storage with a character quota, like a browser's. */
class QuotaStorage implements Storage {
  readonly values = new Map<string, string>()
  quota = Number.POSITIVE_INFINITY
  failWrite: (writeNumber: number) => boolean = () => false
  writes = 0

  get length() {
    return this.values.size
  }
  clear() {
    this.values.clear()
  }
  getItem(key: string) {
    return this.values.get(key) ?? null
  }
  key(index: number) {
    return [...this.values.keys()][index] ?? null
  }
  removeItem(key: string) {
    this.values.delete(key)
  }
  setItem(key: string, value: string) {
    this.writes += 1
    const others = this.used() - (this.values.get(key)?.length ?? 0)
    if (this.failWrite(this.writes) || others + value.length > this.quota) {
      throw new DOMException('full', 'QuotaExceededError')
    }
    this.values.set(key, value)
  }
  used() {
    return [...this.values.values()].reduce((sum, value) => sum + value.length, 0)
  }
}

const content = new StaticContentRepository()
const [first, second] = content.listBooks()
const at = (book: typeof first, chapterProgress: number, updatedAt: string) => ({
  bookId: book.book.id,
  chapterId: book.chapters[0].id,
  paragraphIndex: 0,
  chapterProgress,
  updatedAt,
})
const untimed = (book: typeof first, chapterProgress: number) => ({
  bookId: book.book.id,
  chapterId: book.chapters[0].id,
  paragraphIndex: 0,
  chapterProgress,
})
const noteOn = (book: typeof first, text: string) => ({
  bookId: book.book.id,
  chapterId: book.chapters[0].id,
  content: text,
})

const LOCAL: ReadingData = {
  bookshelf: [first.book.id],
  progress: [at(first, 0.123456789, '2026-12-01T00:00:00.000Z')],
  recentReading: [first.book.id],
  bookmarks: [untimed(first, 0.2)],
  notes: [noteOn(first, '本機筆記')],
  preferences: {
    fontFamily: 'serif', fontScale: 'small', letterSpacing: 'relaxed',
    lineSpacing: 'spacious', readingMode: 'paged', theme: 'sepia',
  },
}
const INCOMING: ReadingData = {
  bookshelf: [second.book.id],
  progress: [
    at(first, 0.5, '2026-12-20T00:00:00.000Z'),
    at(second, 0.4, '2026-12-20T00:00:00.000Z'),
  ],
  recentReading: [second.book.id],
  bookmarks: [untimed(second, 0.7)],
  notes: [noteOn(first, '備份筆記'), noteOn(second, '第二則')],
  preferences: { ...LOCAL.preferences, theme: 'dark' },
}
const OTHER_KEYS = {
  'innovative-novels:authoring-projects:v1': '{"keep":"projects"}',
  'innovative-novels:authoring-session:v1': '{"keep":"session"}',
  'innovative-novels:active-reader-session:v1': '{"keep":"reader"}',
  'another-app': 'keep',
}

function device(data?: ReadingData) {
  const raw = new QuotaStorage()
  for (const [key, value] of Object.entries(OTHER_KEYS)) raw.values.set(key, value)
  const store = new LocalStorageReadingDataStore(new ResilientBrowserStorage(() => raw))
  if (data) expect(store.write(data)).toEqual({ ok: true })
  raw.writes = 0
  return { raw, store, service: new ReadingBackupService(store, content) }
}

function backupOf(data: ReadingData) {
  const parsed = parseReadingBackup(device(data).service.createFile().content)
  if (!parsed.ok) throw new Error(parsed.message)
  return parsed.backup
}

const OVERWRITE = { overwritePreferences: true }

describe('LocalStorageReadingDataStore', () => {
  it('reads an empty device as empty data and writes nothing for no change', () => {
    const { raw, store } = device()

    expect(store.read()).toMatchObject({ bookshelf: [], progress: [], recentReading: [], bookmarks: [], notes: [] })
    expect(store.write(store.read())).toEqual({ ok: true })
    expect(raw.writes).toBe(0)
  })

  it('round-trips every section through a backup file into a cleared device', () => {
    const target = device()

    const result = target.service.restore(backupOf(INCOMING), OVERWRITE)

    expect(result).toMatchObject({ ok: true })
    expect(target.store.read()).toEqual(INCOMING)
    expect(Object.fromEntries(target.raw.values)).toMatchObject(OTHER_KEYS)
  })

  it('adds nothing and writes nothing when the same file is restored again', () => {
    const target = device(LOCAL)
    const backup = backupOf(INCOMING)
    target.service.restore(backup, OVERWRITE)
    const saved = new Map(target.raw.values)
    target.raw.writes = 0

    expect(target.service.restore(backup, OVERWRITE)).toMatchObject({
      ok: true,
      plan: { totals: { added: 0, updated: 0 } },
    })
    expect(target.raw.writes).toBe(0)
    expect(target.raw.values).toEqual(saved)
  })

  // Seven keys change in this restore, so every possible half-way point is here.
  it.each([1, 2, 3, 4, 5, 6, 7])(
    'puts every earlier write back when write %i of 7 fails',
    (failing) => {
      const target = device(LOCAL)
      const before = new Map(target.raw.values)
      target.raw.failWrite = (write) => write === failing

      const result = target.service.restore(backupOf(INCOMING), OVERWRITE)

      expect(result).toEqual({
        ok: false,
        message: expect.stringContaining('沒有還原任何資料'),
      })
      expect(target.raw.values).toEqual(before)
      expect(target.store.read()).toEqual(LOCAL)

      target.raw.failWrite = () => false
      target.raw.writes = 0
      expect(target.service.restore(backupOf(INCOMING), OVERWRITE).ok).toBe(true)
      expect(target.raw.writes).toBe(7)
    },
  )

  it.each([0, 1, 40, 150, 300])(
    'leaves the device as it was when only %i characters are free',
    (free) => {
      const target = device(LOCAL)
      const before = new Map(target.raw.values)
      target.raw.quota = target.raw.used() + free

      expect(target.service.restore(backupOf(INCOMING), OVERWRITE).ok).toBe(false)
      expect(target.raw.values).toEqual(before)
    },
  )

  it('keeps the old data in this tab and says so when it cannot be saved back', () => {
    const target = device(LOCAL)
    target.raw.failWrite = (write) => write >= 3

    expect(target.service.restore(backupOf(INCOMING), OVERWRITE)).toEqual({
      ok: false,
      message: expect.stringContaining('不要關閉分頁'),
    })
    expect(target.store.read()).toEqual(LOCAL)
  })

  it('does not count session memory as restored when browser storage is blocked', () => {
    const store = new LocalStorageReadingDataStore(
      new ResilientBrowserStorage(() => {
        throw new Error('blocked')
      }),
    )
    const service = new ReadingBackupService(store, content)

    expect(service.restore(backupOf(INCOMING), OVERWRITE).ok).toBe(false)
    expect(store.read().bookshelf).toEqual([])
  })

  it('never reads authoring work into the backup', () => {
    expect(device(LOCAL).service.createFile().content).not.toContain('keep')
  })
})
