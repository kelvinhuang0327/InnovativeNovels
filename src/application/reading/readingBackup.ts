import { bookId, chapterId } from '../../domain/catalog/identifiers'
import type { ChapterBookmark } from '../../domain/reading/chapterBookmark'
import type { ChapterReadingNote } from '../../domain/reading/chapterReadingNote'
import {
  normalizeReaderPreferences,
  type ReaderPreferences,
} from '../../domain/reading/readerPreferences'
import type { TimedReadingPosition } from '../../domain/reading/readingPosition'

export const READING_BACKUP_FORMAT = 'innovative-novels.reading-backup'
export const READING_BACKUP_VERSION = 1
export const MAX_READING_BACKUP_BYTES = 15 * 1024 * 1024

/** Everything a reader saves in this browser, in stored order. */
export interface ReadingData {
  readonly bookshelf: readonly string[]
  readonly progress: readonly TimedReadingPosition[]
  readonly recentReading: readonly string[]
  readonly bookmarks: readonly ChapterBookmark[]
  readonly notes: readonly ChapterReadingNote[]
  readonly preferences: ReaderPreferences
}

export type ReadingDataSection = keyof ReadingData

export interface ReadingBackup {
  readonly exportedAt?: string
  readonly data: Omit<ReadingData, 'preferences'> & {
    readonly preferences?: ReaderPreferences
  }
  /** Records in the file that could not be read, per section. */
  readonly malformed: Readonly<Record<ReadingDataSection, number>>
}

export interface ReadingBackupFile {
  readonly size: number
  text(): Promise<string>
}

export type ReadingBackupReadResult =
  | { readonly ok: true; readonly backup: ReadingBackup }
  | { readonly ok: false; readonly message: string }

export function serializeReadingBackup(data: ReadingData, now: Date): string {
  return JSON.stringify(
    {
      format: READING_BACKUP_FORMAT,
      version: READING_BACKUP_VERSION,
      exportedAt: now.toISOString(),
      data,
    },
    null,
    2,
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isTime(value: unknown): value is string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value))
}

function readChapterRecord(value: unknown) {
  return isRecord(value) && isId(value.bookId) && isId(value.chapterId)
    ? {
        record: value,
        ids: { bookId: bookId(value.bookId), chapterId: chapterId(value.chapterId) },
      }
    : undefined
}

function readPosition(value: unknown): TimedReadingPosition | undefined {
  const entry = readChapterRecord(value)
  const { paragraphIndex, chapterProgress, updatedAt } = entry?.record ?? {}

  return entry &&
    typeof paragraphIndex === 'number' &&
    typeof chapterProgress === 'number'
    ? {
        ...entry.ids,
        paragraphIndex,
        chapterProgress,
        ...(isTime(updatedAt) ? { updatedAt } : {}),
      }
    : undefined
}

function readNote(value: unknown): ChapterReadingNote | undefined {
  const entry = readChapterRecord(value)
  const content = entry?.record.content

  return entry && isId(content) ? { ...entry.ids, content } : undefined
}

/** Parses a backup file. One unreadable record is counted, not fatal. */
export function parseReadingBackup(raw: string): ReadingBackupReadResult {
  let document: unknown

  try {
    document = JSON.parse(raw)
  } catch {
    return { ok: false, message: '這不是有效的 JSON 檔案，或檔案已損壞。' }
  }

  if (!isRecord(document) || document.format !== READING_BACKUP_FORMAT) {
    return { ok: false, message: '這不是閱讀資料備份檔。' }
  }

  if (document.version !== READING_BACKUP_VERSION) {
    return {
      ok: false,
      message: '不支援這個備份檔的版本，請更新 App 後再試。',
    }
  }

  const data = document.data
  const malformed: Record<ReadingDataSection, number> = {
    bookshelf: 0,
    progress: 0,
    recentReading: 0,
    bookmarks: 0,
    notes: 0,
    preferences: 0,
  }

  if (
    !isRecord(data) ||
    !Array.isArray(data.bookshelf) ||
    !Array.isArray(data.progress) ||
    !Array.isArray(data.recentReading) ||
    !Array.isArray(data.bookmarks) ||
    !Array.isArray(data.notes)
  ) {
    return { ok: false, message: '備份檔的內容不完整。' }
  }

  function readAll<Entry>(
    section: ReadingDataSection,
    values: readonly unknown[],
    read: (value: unknown) => Entry | undefined,
  ): readonly Entry[] {
    return values.flatMap((value) => {
      const entry = read(value)
      if (entry === undefined) {
        malformed[section] += 1
        return []
      }
      return [entry]
    })
  }

  const readId = (value: unknown) => (isId(value) ? value : undefined)

  return {
    ok: true,
    backup: {
      exportedAt: isTime(document.exportedAt) ? document.exportedAt : undefined,
      data: {
        bookshelf: readAll('bookshelf', data.bookshelf, readId),
        progress: readAll('progress', data.progress, readPosition),
        recentReading: readAll('recentReading', data.recentReading, readId),
        bookmarks: readAll('bookmarks', data.bookmarks, readPosition),
        notes: readAll('notes', data.notes, readNote),
        preferences: readAll(
          'preferences',
          data.preferences === undefined ? [] : [data.preferences],
          (value) =>
            isRecord(value) ? normalizeReaderPreferences(value) : undefined,
        )[0],
      },
      malformed,
    },
  }
}

export async function readReadingBackupFile(
  file: ReadingBackupFile,
): Promise<ReadingBackupReadResult> {
  if (file.size > MAX_READING_BACKUP_BYTES) {
    return { ok: false, message: '備份檔超過 15 MB 上限。' }
  }

  try {
    return parseReadingBackup(await file.text())
  } catch {
    return { ok: false, message: '無法讀取這個檔案。' }
  }
}
