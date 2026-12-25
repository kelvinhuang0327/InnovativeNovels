import type { ReadingData } from '../../application/reading/readingBackup'
import type {
  ReadingDataStore,
  ReadingDataWriteResult,
} from '../../application/reading/readingDataStore'
import {
  BOOK_SHELF_STORAGE_KEY,
  LocalStorageBookShelfRepository,
  serializeBookShelf,
} from './localStorageBookShelfRepository'
import {
  CHAPTER_BOOKMARKS_STORAGE_KEY,
  LocalStorageChapterBookmarksRepository,
  serializeChapterBookmarks,
} from './localStorageChapterBookmarksRepository'
import {
  chapterReadingNoteStorageKey,
  LocalStorageChapterReadingNotesRepository,
  serializeChapterReadingNote,
} from './localStorageChapterReadingNotesRepository'
import {
  LocalStorageReaderPreferencesRepository,
  READER_PREFERENCES_STORAGE_KEY,
  serializeReaderPreferences,
} from './localStorageReaderPreferencesRepository'
import {
  parseTimedReadingPositions,
  READING_STATE_STORAGE_KEY,
  serializeTimedReadingPositions,
} from './localStorageReadingStateRepository'
import {
  LocalStorageRecentReadingRepository,
  RECENT_READING_STORAGE_KEY,
  serializeRecentReading,
} from './localStorageRecentReadingRepository'

interface PersistentStorage extends Storage {
  /** Throws instead of keeping the value only for this tab. */
  setItemPersistently(key: string, value: string): void
}

function toStoredItems(data: ReadingData): ReadonlyMap<string, string> {
  return new Map([
    [BOOK_SHELF_STORAGE_KEY, serializeBookShelf(data.bookshelf)],
    [READING_STATE_STORAGE_KEY, serializeTimedReadingPositions(data.progress)],
    [RECENT_READING_STORAGE_KEY, serializeRecentReading(data.recentReading)],
    [CHAPTER_BOOKMARKS_STORAGE_KEY, serializeChapterBookmarks(data.bookmarks)],
    [
      READER_PREFERENCES_STORAGE_KEY,
      serializeReaderPreferences(data.preferences),
    ],
    ...data.notes.map(
      (note) =>
        [
          chapterReadingNoteStorageKey(note.bookId, note.chapterId),
          serializeChapterReadingNote(note),
        ] as const,
    ),
  ])
}

export class LocalStorageReadingDataStore implements ReadingDataStore {
  private readonly storage: PersistentStorage

  constructor(storage: PersistentStorage) {
    this.storage = storage
  }

  read(): ReadingData {
    const { storage } = this

    return {
      bookshelf: new LocalStorageBookShelfRepository(storage).list(),
      progress: parseTimedReadingPositions(
        storage.getItem(READING_STATE_STORAGE_KEY),
      ),
      recentReading: new LocalStorageRecentReadingRepository(storage).list(),
      bookmarks: new LocalStorageChapterBookmarksRepository(storage).list(),
      notes: new LocalStorageChapterReadingNotesRepository(storage).list(),
      preferences: new LocalStorageReaderPreferencesRepository(storage).load(),
    }
  }

  write(next: ReadingData): ReadingDataWriteResult {
    const current = toStoredItems(this.read())
    const changes = [...toStoredItems(next)].filter(
      ([key, value]) => current.get(key) !== value,
    )
    const replaced: (readonly [key: string, previous: string | null])[] = []

    try {
      for (const [key, value] of changes) {
        const previous = this.storage.getItem(key)
        this.storage.setItemPersistently(key, value)
        replaced.push([key, previous])
        if (this.storage.getItem(key) !== value) {
          throw new Error('Browser storage did not keep the restored value.')
        }
      }
      return { ok: true }
    } catch {
      // A write that throws leaves its own key as it was.
      return { ok: false, rolledBack: this.rollBack(replaced) }
    }
  }

  private rollBack(
    replaced: readonly (readonly [key: string, previous: string | null])[],
  ): boolean {
    // Free everything this restore wrote first, so the old values fit again.
    for (const [key] of replaced) {
      this.storage.removeItem(key)
    }

    let complete = true

    for (const [key, previous] of replaced) {
      if (previous === null) continue
      try {
        this.storage.setItemPersistently(key, previous)
      } catch {
        this.storage.setItem(key, previous)
        complete = false
      }
    }

    return complete
  }
}
