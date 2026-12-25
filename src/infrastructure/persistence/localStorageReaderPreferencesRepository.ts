import type { ReaderPreferencesRepository } from '../../application/reading/readerPreferencesRepository'
import {
  DEFAULT_READER_PREFERENCES,
  normalizeReaderPreferences,
  type ReaderPreferences,
} from '../../domain/reading/readerPreferences'

export const READER_PREFERENCES_STORAGE_KEY =
  'innovative-novels:reader-preferences:v1'

interface StoredPreferencesEnvelope {
  readonly schemaVersion: 1
  readonly fontFamily: string
  readonly fontScale: string
  readonly letterSpacing: string
  readonly lineSpacing: string
  readonly readingMode?: string
  readonly theme: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function serializeReaderPreferences(
  preferences: ReaderPreferences,
): string {
  return JSON.stringify({
    schemaVersion: 1,
    fontFamily: preferences.fontFamily,
    fontScale: preferences.fontScale,
    letterSpacing: preferences.letterSpacing,
    lineSpacing: preferences.lineSpacing,
    readingMode: preferences.readingMode,
    theme: preferences.theme,
  } satisfies StoredPreferencesEnvelope)
}

function parsePreferences(serialized: string | null): ReaderPreferences {
  if (!serialized) {
    return DEFAULT_READER_PREFERENCES
  }

  try {
    const candidate: unknown = JSON.parse(serialized)

    return isRecord(candidate) && candidate.schemaVersion === 1
      ? (normalizeReaderPreferences(candidate) ?? DEFAULT_READER_PREFERENCES)
      : DEFAULT_READER_PREFERENCES
  } catch {
    return DEFAULT_READER_PREFERENCES
  }
}

export class LocalStorageReaderPreferencesRepository
  implements ReaderPreferencesRepository
{
  private readonly storage: Storage

  constructor(storage: Storage) {
    this.storage = storage
  }

  load(): ReaderPreferences {
    try {
      return parsePreferences(
        this.storage.getItem(READER_PREFERENCES_STORAGE_KEY),
      )
    } catch {
      return DEFAULT_READER_PREFERENCES
    }
  }

  save(preferences: ReaderPreferences): void {
    try {
      this.storage.setItem(
        READER_PREFERENCES_STORAGE_KEY,
        serializeReaderPreferences(preferences),
      )
    } catch {
      // Persistence failures leave app functional with fallback defaults.
    }
  }
}
