import type { ReadingStateRepository } from '../../application/reading/readingStateRepository'
import { bookId, chapterId } from '../../domain/catalog/identifiers'
import type {
  ReadingPosition,
  TimedReadingPosition,
} from '../../domain/reading/readingPosition'

export const READING_STATE_STORAGE_KEY =
  'innovative-novels:reading-state:v1'

const CURRENT_SCHEMA_VERSION = 2

interface StoredPosition {
  readonly bookId: string
  readonly chapterId: string
  readonly chapterProgress: number
  /** When this position last changed; absent on positions saved before the field existed. */
  readonly updatedAt?: string
}

interface ReadingStateEnvelope {
  readonly schemaVersion: 1 | 2
  readonly positions: Record<string, StoredPosition>
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isValidChapterProgress(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= 1
  )
}

function parseEnvelope(serialized: string | null): ReadingStateEnvelope | undefined {
  if (!serialized) {
    return undefined
  }

  try {
    const candidate: unknown = JSON.parse(serialized)

    if (
      !isRecord(candidate) ||
      (candidate.schemaVersion !== 1 && candidate.schemaVersion !== 2) ||
      !isRecord(candidate.positions)
    ) {
      return undefined
    }

    const schemaVersion = candidate.schemaVersion
    const positions: Record<string, StoredPosition> = {}

    for (const [positionBookId, value] of Object.entries(candidate.positions)) {
      if (
        positionBookId.trim().length === 0 ||
        !isRecord(value) ||
        value.bookId !== positionBookId ||
        typeof value.chapterId !== 'string' ||
        value.chapterId.trim().length === 0
      ) {
        // Skip only the malformed entry: one corrupted position must not
        // discard every other book's saved progress, and the next save
        // must not overwrite the salvageable entries.
        continue
      }

      positions[positionBookId] = {
        bookId: positionBookId,
        chapterId: value.chapterId,
        chapterProgress:
          schemaVersion === 2 && isValidChapterProgress(value.chapterProgress)
            ? value.chapterProgress
            : 0,
        ...(typeof value.updatedAt === 'string'
          ? { updatedAt: value.updatedAt }
          : {}),
      }
    }

    return { schemaVersion, positions }
  } catch {
    return undefined
  }
}

export function parseTimedReadingPositions(
  serialized: string | null,
): readonly TimedReadingPosition[] {
  return Object.values(parseEnvelope(serialized)?.positions ?? {}).map(
    (position) => ({
      ...position,
      bookId: bookId(position.bookId),
      chapterId: chapterId(position.chapterId),
      paragraphIndex: 0,
    }),
  )
}

export function serializeTimedReadingPositions(
  positions: readonly TimedReadingPosition[],
): string {
  return JSON.stringify({
    schemaVersion: CURRENT_SCHEMA_VERSION,
    positions: Object.fromEntries(
      positions.map((position) => [
        position.bookId,
        {
          bookId: position.bookId,
          chapterId: position.chapterId,
          chapterProgress: position.chapterProgress,
          updatedAt: position.updatedAt,
        },
      ]),
    ),
  } satisfies ReadingStateEnvelope)
}

export class LocalStorageReadingStateRepository
  implements ReadingStateRepository
{
  private readonly storage: Storage
  private readonly now: () => Date

  constructor(storage: Storage, now: () => Date = () => new Date()) {
    this.storage = storage
    this.now = now
  }

  load(requestedBookId: string): ReadingPosition | undefined {
    try {
      const envelope = parseEnvelope(
        this.storage.getItem(READING_STATE_STORAGE_KEY),
      )
      const position = envelope?.positions[requestedBookId]

      return position
        ? {
            bookId: bookId(position.bookId),
            chapterId: chapterId(position.chapterId),
            paragraphIndex: 0,
            chapterProgress: position.chapterProgress,
          }
        : undefined
    } catch {
      return undefined
    }
  }

  save(position: ReadingPosition): void {
    try {
      const current =
        parseEnvelope(this.storage.getItem(READING_STATE_STORAGE_KEY)) ?? {
          schemaVersion: CURRENT_SCHEMA_VERSION,
          positions: {},
        }

      const chapterProgress = isValidChapterProgress(position.chapterProgress)
        ? position.chapterProgress
        : 0
      const previous = current.positions[position.bookId]
      // Reopening a book saves the same position again; that is not new progress.
      const updatedAt =
        previous?.chapterId === position.chapterId &&
        previous.chapterProgress === chapterProgress
          ? previous.updatedAt
          : this.now().toISOString()

      this.storage.setItem(
        READING_STATE_STORAGE_KEY,
        JSON.stringify({
          schemaVersion: CURRENT_SCHEMA_VERSION,
          positions: {
            ...current.positions,
            [position.bookId]: {
              bookId: position.bookId,
              chapterId: position.chapterId,
              chapterProgress,
              updatedAt,
            },
          },
        } satisfies ReadingStateEnvelope),
      )
    } catch {
      // Storage failures leave the reading journey usable without persistence.
    }
  }

  listSavedPositions(): readonly ReadingPosition[] {
    try {
      const envelope = parseEnvelope(
        this.storage.getItem(READING_STATE_STORAGE_KEY),
      )

      if (!envelope) {
        return []
      }

      return Object.values(envelope.positions).map((position) => ({
        bookId: bookId(position.bookId),
        chapterId: chapterId(position.chapterId),
        paragraphIndex: 0,
        chapterProgress: position.chapterProgress,
      }))
    } catch {
      return []
    }
  }
}
