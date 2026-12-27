import type { ParsedContentBook } from './catalogContentContract'

/** What the first load needs to know about a book: everything but its prose. */
export interface CatalogEntry {
  readonly bookId: string
  readonly catalogSequence: number
  readonly title: string
  readonly authorName: string
  readonly categoryLabel: string
  readonly description: string
  readonly chapters: readonly {
    readonly chapterId: string
    readonly sequence: number
    readonly title: string
    readonly access: string
    /** Omitted when the chapter has no prose to open. */
    readonly paragraphCount?: number
  }[]
}

export function toCatalogEntry({
  book,
  catalogSequence,
  chapters,
  description,
}: ParsedContentBook): CatalogEntry {
  return {
    bookId: book.id,
    catalogSequence,
    title: book.title,
    authorName: book.authorName,
    categoryLabel: book.categoryLabel,
    description,
    chapters: chapters.map(({ chapter, prose }) => ({
      chapterId: chapter.id,
      sequence: chapter.sequence,
      title: chapter.title,
      access: chapter.access,
      paragraphCount: prose?.length,
    })),
  }
}
