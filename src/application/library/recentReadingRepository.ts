export const MAX_RECENT_READING_BOOKS = 20

export interface RecentReadingRepository {
  list(): readonly string[]
  touch(bookId: string): void
}
