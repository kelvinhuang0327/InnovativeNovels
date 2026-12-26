import type { BookId, ChapterId } from '../catalog/identifiers'

export interface ReadingPosition {
  readonly bookId: BookId
  readonly chapterId: ChapterId
  readonly paragraphIndex: number
  readonly chapterProgress: number
}

/** A saved position with the time it last changed, when that is known. */
export interface TimedReadingPosition extends ReadingPosition {
  readonly updatedAt?: string
}
