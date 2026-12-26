import type { ContentRepository } from '../catalog/contentRepository'
import { MAX_RECENT_READING_BOOKS } from '../library/recentReadingRepository'
import type { TextFileExport } from '../export/textFileExportPort'
import type { ReadingPosition } from '../../domain/reading/readingPosition'
import {
  readReadingBackupFile,
  serializeReadingBackup,
  type ReadingBackup,
  type ReadingBackupFile,
  type ReadingBackupReadResult,
  type ReadingData,
  type ReadingDataSection,
} from './readingBackup'
import type { ReadingDataStore } from './readingDataStore'
import { resolveReadingTarget, type ReadingTarget } from './readingUseCases'

export interface RestoreOptions {
  readonly overwritePreferences: boolean
}

export interface RestoreCounts {
  readonly added: number
  readonly updated: number
  readonly skipped: number
  /** Already here with the same content. */
  readonly same: number
}

export interface RestoreSectionPlan extends RestoreCounts {
  readonly section: ReadingDataSection
  readonly label: string
}

export interface SkippedRecord {
  readonly section: string
  readonly title: string
  readonly reason: string
}

export interface RestorePlan {
  readonly sections: readonly RestoreSectionPlan[]
  readonly totals: RestoreCounts
  readonly skipped: readonly SkippedRecord[]
  readonly next: ReadingData
}

export type RestoreResult =
  | { readonly ok: true; readonly plan: RestorePlan }
  | { readonly ok: false; readonly message: string }

type EntryOf<Section extends ReadingDataSection> =
  ReadingData[Section] extends readonly (infer Entry)[]
    ? Entry
    : ReadingData[Section]

type Decision<Entry> =
  | { readonly kind: 'same' }
  | { readonly kind: 'update'; readonly entry: Entry }
  | { readonly kind: 'skip'; readonly reason: string }

interface MergeRule<Entry> {
  readonly label: string
  /** Records with the same key describe the same thing. */
  readonly key: (entry: Entry) => string
  /** What must still exist in the library. Omitted when nothing has to. */
  readonly target?: (entry: Entry) => {
    readonly bookId: string
    readonly chapterId?: string
    readonly position?: ReadingPosition
  }
  readonly limit?: number
  /** Both sides have a record for this key. */
  readonly decide: (
    local: Entry,
    incoming: Entry,
    options: RestoreOptions,
  ) => Decision<Entry>
}

const RESTORED_NOTE_MARKER = '—— 還原的筆記 ——'

function noteParts(content: string): readonly string[] {
  return content
    .split(RESTORED_NOTE_MARKER)
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
}

function samePlace(left: ReadingPosition, right: ReadingPosition): boolean {
  return (
    left.chapterId === right.chapterId &&
    left.paragraphIndex === right.paragraphIndex &&
    left.chapterProgress === right.chapterProgress
  )
}

const chapterKey = (entry: { bookId: string; chapterId: string }) =>
  JSON.stringify([entry.bookId, entry.chapterId])

/** The merge rules. The preview and the restore both run this table. */
const MERGE_RULES: {
  readonly [Section in ReadingDataSection]: MergeRule<EntryOf<Section>>
} = {
  bookshelf: {
    label: '書架',
    key: (id) => id,
    target: (id) => ({ bookId: id }),
    decide: () => ({ kind: 'same' }),
  },
  progress: {
    label: '閱讀進度',
    key: (position) => position.bookId,
    target: (position) => ({
      bookId: position.bookId,
      chapterId: position.chapterId,
      position,
    }),
    decide: (local, incoming) => {
      if (samePlace(local, incoming)) {
        return { kind: 'same' }
      }
      if (!local.updatedAt || !incoming.updatedAt) {
        return { kind: 'skip', reason: '沒有時間可比較，保留本機進度' }
      }
      return Date.parse(incoming.updatedAt) > Date.parse(local.updatedAt)
        ? { kind: 'update', entry: incoming }
        : { kind: 'skip', reason: '備份的進度沒有比較新，保留本機進度' }
    },
  },
  recentReading: {
    label: '最近閱讀',
    key: (id) => id,
    target: (id) => ({ bookId: id }),
    limit: MAX_RECENT_READING_BOOKS,
    decide: () => ({ kind: 'same' }),
  },
  bookmarks: {
    label: '章節書籤',
    key: chapterKey,
    target: (bookmark) => ({
      bookId: bookmark.bookId,
      chapterId: bookmark.chapterId,
      position: bookmark,
    }),
    decide: (local, incoming) =>
      samePlace(local, incoming)
        ? { kind: 'same' }
        : { kind: 'skip', reason: '同一章已有書籤且沒有時間可比較，保留本機書籤' },
  },
  notes: {
    label: '章節筆記',
    key: chapterKey,
    target: (note) => ({ bookId: note.bookId, chapterId: note.chapterId }),
    decide: (local, incoming) => {
      const kept = noteParts(local.content)
      const extra = noteParts(incoming.content).filter(
        (part) => !kept.includes(part),
      )
      return extra.length === 0
        ? { kind: 'same' }
        : {
            kind: 'update',
            entry: {
              ...local,
              content: [local.content, ...extra].join(
                `\n\n${RESTORED_NOTE_MARKER}\n\n`,
              ),
            },
          }
    },
  },
  preferences: {
    label: '閱讀設定',
    key: () => 'preferences',
    decide: (local, incoming, { overwritePreferences }) => {
      if (
        (Object.keys(local) as (keyof typeof local)[]).every(
          (name) => local[name] === incoming[name],
        )
      ) {
        return { kind: 'same' }
      }
      return overwritePreferences
        ? { kind: 'update', entry: incoming }
        : { kind: 'skip', reason: '未勾選覆蓋，保留目前設定' }
    },
  },
}

const UNREADABLE_REASONS: Record<
  Exclude<ReadingTarget['status'], 'readable'>,
  string
> = {
  'missing-book': '書庫裡已沒有這本書',
  'missing-chapter': '書裡已沒有這一章',
  'closed-chapter': '這一章目前無法閱讀',
  'invalid-position': '位置超出這一章的範圍',
}

function mergeSection<Entry>(
  rule: MergeRule<Entry>,
  local: readonly Entry[],
  incoming: readonly Entry[],
  malformed: number,
  contentRepository: ContentRepository,
  options: RestoreOptions,
) {
  const merged = new Map(local.map((entry) => [rule.key(entry), entry]))
  const skipped: SkippedRecord[] = []
  const counts = { added: 0, updated: 0, skipped: malformed, same: 0 }

  if (malformed > 0) {
    skipped.push({
      section: rule.label,
      title: `${malformed} 筆`,
      reason: '資料格式錯誤',
    })
  }

  for (const entry of incoming) {
    const key = rule.key(entry)
    const wanted = rule.target?.(entry)
    const target =
      wanted &&
      resolveReadingTarget(
        contentRepository,
        wanted.bookId,
        wanted.chapterId,
        wanted.position,
      )
    const skip = (reason: string) => {
      counts.skipped += 1
      skipped.push({
        section: rule.label,
        title: wanted
          ? [
              target?.book?.book.title ?? wanted.bookId,
              target?.chapter?.title ?? wanted.chapterId,
            ]
              .filter(Boolean)
              .join('・')
          : rule.label,
        reason,
      })
    }

    if (target && target.status !== 'readable') {
      skip(UNREADABLE_REASONS[target.status])
      continue
    }

    const existing = merged.get(key)

    if (existing === undefined) {
      if (rule.limit !== undefined && merged.size >= rule.limit) {
        skip(`超過 ${rule.limit} 筆上限`)
      } else {
        merged.set(key, entry)
        counts.added += 1
      }
      continue
    }

    const decision = rule.decide(existing, entry, options)

    if (decision.kind === 'skip') {
      skip(decision.reason)
    } else if (decision.kind === 'update') {
      merged.set(key, decision.entry)
      counts.updated += 1
    } else {
      counts.same += 1
    }
  }

  return { entries: [...merged.values()], counts, skipped }
}

/** Works out what restoring would do, without saving anything. */
export function planReadingRestore(
  local: ReadingData,
  { data, malformed }: ReadingBackup,
  contentRepository: ContentRepository,
  options: RestoreOptions,
): RestorePlan {
  const merge = <Section extends ReadingDataSection>(
    section: Section,
    localEntries: readonly EntryOf<Section>[],
    incoming: readonly EntryOf<Section>[],
  ) =>
    mergeSection<EntryOf<Section>>(
      MERGE_RULES[section],
      localEntries,
      incoming,
      malformed[section],
      contentRepository,
      options,
    )

  const merged = {
    bookshelf: merge('bookshelf', local.bookshelf, data.bookshelf),
    progress: merge('progress', local.progress, data.progress),
    recentReading: merge(
      'recentReading',
      local.recentReading,
      data.recentReading,
    ),
    bookmarks: merge('bookmarks', local.bookmarks, data.bookmarks),
    notes: merge('notes', local.notes, data.notes),
    preferences: merge(
      'preferences',
      [local.preferences],
      data.preferences ? [data.preferences] : [],
    ),
  }
  const sections = (Object.keys(merged) as ReadingDataSection[]).map(
    (section) => ({
      section,
      label: MERGE_RULES[section].label,
      ...merged[section].counts,
    }),
  )
  const total = (name: keyof RestoreCounts) =>
    sections.reduce((sum, section) => sum + section[name], 0)

  return {
    sections,
    totals: {
      added: total('added'),
      updated: total('updated'),
      skipped: total('skipped'),
      same: total('same'),
    },
    skipped: Object.values(merged).flatMap((section) => section.skipped),
    next: {
      bookshelf: merged.bookshelf.entries,
      progress: merged.progress.entries,
      recentReading: merged.recentReading.entries,
      bookmarks: merged.bookmarks.entries,
      notes: merged.notes.entries,
      preferences: merged.preferences.entries[0],
    },
  }
}

/** The backup and restore actions offered to the reader. */
export class ReadingBackupService {
  private readonly store: ReadingDataStore
  private readonly contentRepository: ContentRepository
  private readonly now: () => Date

  constructor(
    store: ReadingDataStore,
    contentRepository: ContentRepository,
    now: () => Date = () => new Date(),
  ) {
    this.store = store
    this.contentRepository = contentRepository
    this.now = now
  }

  createFile(): TextFileExport {
    const now = this.now()
    const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
      .map((part) => String(part).padStart(2, '0'))
      .join('-')

    return {
      filename: `innovative-novels-reading-backup-${date}.json`,
      content: serializeReadingBackup(this.store.read(), now),
      mimeType: 'application/json',
    }
  }

  open(file: ReadingBackupFile): Promise<ReadingBackupReadResult> {
    return readReadingBackupFile(file)
  }

  preview(backup: ReadingBackup, options: RestoreOptions): RestorePlan {
    return planReadingRestore(
      this.store.read(),
      backup,
      this.contentRepository,
      options,
    )
  }

  /** Merges into what is saved now, which may have changed since the preview. */
  restore(backup: ReadingBackup, options: RestoreOptions): RestoreResult {
    const plan = this.preview(backup, options)
    const written = this.store.write(plan.next)

    if (written.ok) {
      return { ok: true, plan }
    }

    return {
      ok: false,
      message: written.rolledBack
        ? '瀏覽器儲存空間不足或無法使用，沒有還原任何資料，原有資料保留。'
        : '還原失敗，部分原有資料只暫存在這個分頁。請先不要關閉分頁，立即備份閱讀資料。',
    }
  }
}
