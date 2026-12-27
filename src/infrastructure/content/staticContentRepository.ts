import type {
  ContentBook,
  ContentRepository,
  DeferredProse,
} from '../../application/catalog/contentRepository'
import type { ChapterAccess } from '../../domain/access/chapterAccess'
import { chapterSequence } from '../../domain/catalog/chapter'
import { bookId, chapterId } from '../../domain/catalog/identifiers'
import { parseContentBookFixture } from './catalogContentContract'
import type { CatalogEntry } from './catalogEntry'
import { fetchBookFile, type BookFileLoader } from './fetchBookFile'

const catalogEntries = Object.values(
  import.meta.glob('./books/*.json', {
    eager: true,
    import: 'default',
    query: '?catalog',
  }) as Record<string, CatalogEntry>,
).sort((left, right) => left.catalogSequence - right.catalogSequence)

const books: readonly ContentBook[] = catalogEntries.map((entry) => ({
  book: {
    id: bookId(entry.bookId),
    title: entry.title,
    authorName: entry.authorName,
    categoryLabel: entry.categoryLabel,
  },
  catalogSequence: entry.catalogSequence,
  description: entry.description,
  chapters: entry.chapters.map((chapter) => ({
    id: chapterId(chapter.chapterId),
    bookId: bookId(entry.bookId),
    title: chapter.title,
    sequence: chapterSequence(chapter.sequence),
    access: chapter.access as ChapterAccess,
  })),
}))

const booksById = new Map(
  books.map((entry) => [entry.book.id as string, entry]),
)

const paragraphCounts = new Map(
  catalogEntries.flatMap((entry) =>
    entry.chapters.map(
      (chapter) => [chapter.chapterId, chapter.paragraphCount] as const,
    ),
  ),
)

/** The catalog is in memory from the start; prose arrives one book at a time. */
export class StaticContentRepository implements ContentRepository {
  readonly deferredProse: DeferredProse = {
    isLoaded: (requestedBookId) => this.loadedBookIds.has(requestedBookId),
    load: (requestedBookId) => this.loadBook(requestedBookId),
    paragraphCount: (requestedChapterId) =>
      paragraphCounts.get(requestedChapterId),
  }

  private readonly readBookFile: BookFileLoader
  private readonly loadedBookIds = new Set<string>()
  private readonly loading = new Map<string, Promise<void>>()
  private readonly proseByChapterId = new Map<string, readonly string[]>()

  constructor(readBookFile: BookFileLoader = fetchBookFile) {
    this.readBookFile = readBookFile
  }

  listBooks(): readonly ContentBook[] {
    return books
  }

  getBook(requestedBookId: string): ContentBook | undefined {
    return booksById.get(requestedBookId)
  }

  getChapterProse(requestedChapterId: string): readonly string[] | undefined {
    return this.proseByChapterId.get(requestedChapterId)
  }

  private loadBook(requestedBookId: string): Promise<void> {
    if (this.loadedBookIds.has(requestedBookId)) {
      return Promise.resolve()
    }

    const current = this.loading.get(requestedBookId)
    if (current) {
      return current
    }

    const started = this.readBook(requestedBookId).finally(() =>
      this.loading.delete(requestedBookId),
    )
    this.loading.set(requestedBookId, started)
    return started
  }

  private async readBook(requestedBookId: string): Promise<void> {
    const bookPath = `./books/${requestedBookId}.json`
    const { chapters } = parseContentBookFixture(
      bookPath,
      await this.readBookFile(bookPath),
    )
    const proseByChapterId = new Map(
      chapters.map(({ chapter, prose }) => [chapter.id as string, prose]),
    )

    // A file that does not match the catalog counts as a failed load, so the
    // reader is offered a retry instead of a chapter that cannot open.
    for (const { id } of booksById.get(requestedBookId)?.chapters ?? []) {
      if (proseByChapterId.get(id)?.length !== paragraphCounts.get(id)) {
        throw new Error(`Book file ${bookPath} does not match the catalog`)
      }
    }

    for (const [id, prose] of proseByChapterId) {
      if (prose) {
        this.proseByChapterId.set(id, prose)
      }
    }
    this.loadedBookIds.add(requestedBookId)
  }
}
