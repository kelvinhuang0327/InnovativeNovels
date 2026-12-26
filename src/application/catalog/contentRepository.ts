import type { Book } from '../../domain/catalog/book'
import type { Chapter } from '../../domain/catalog/chapter'

export interface ContentBook {
  readonly book: Book
  readonly catalogSequence?: number
  readonly description: string
  readonly chapters: readonly Chapter[]
}

/** Prose that is fetched one book at a time, the first time a book is opened. */
export interface DeferredProse {
  isLoaded(bookId: string): boolean
  /** Resolves once every chapter of the book can be read. Safe to repeat. */
  load(bookId: string): Promise<void>
  /** Known from the catalog, so checking a position never waits for prose. */
  paragraphCount(chapterId: string): number | undefined
}

export interface ContentRepository {
  listBooks(): readonly ContentBook[]
  getBook(bookId: string): ContentBook | undefined
  /** Prose already in memory. A book in `deferredProse` must be loaded first. */
  getChapterProse(chapterId: string): readonly string[] | undefined
  /** Omitted by a repository that keeps all of its prose in memory. */
  readonly deferredProse?: DeferredProse
}
