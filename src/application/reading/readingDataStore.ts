import type { ReadingData } from './readingBackup'

export type ReadingDataWriteResult =
  | { readonly ok: true }
  | {
      readonly ok: false
      /** False when even the previous values could not be put back. */
      readonly rolledBack: boolean
    }

export interface ReadingDataStore {
  read(): ReadingData
  /** Saves every section or none of them. */
  write(next: ReadingData): ReadingDataWriteResult
}
