import type { DraftChapter } from './authoringContracts'
import {
  parseExchangeChapter,
  unsupportedFieldErrors,
  type ContinuationExchangeChapter,
  type ContinuationValidationErrorCode,
} from './continuationExchange'

export interface ChapterRewriteError {
  readonly code:
    | ContinuationValidationErrorCode
    | 'CHAPTER_NOT_FOUND'
    | 'SEQUENCE_MISMATCH'
    | 'TITLE_MISMATCH'
    | 'LENGTH_OUT_OF_RANGE'
    | 'UNCHANGED'
  readonly message: string
}

export type ChapterRewriteParseResult =
  | { readonly ok: true; readonly chapter: ContinuationExchangeChapter }
  | { readonly ok: false; readonly errors: readonly ChapterRewriteError[] }

const ROOT_FIELDS = new Set(['chapters'])

/** Short chapters may be written out in full; long ones may at most double. */
const ALWAYS_ALLOWED_LENGTH = 5_000

export function proseLength(prose: string): number {
  return Array.from(prose.replace(/\s/g, '')).length
}

export function chapterRewriteLengthRange(chapter: DraftChapter): {
  readonly min: number
  readonly max: number
} {
  const length = proseLength(chapter.prose.join(''))
  return {
    min: Math.max(1, Math.floor(length / 2)),
    max: Math.max(ALWAYS_ALLOWED_LENGTH, length * 2),
  }
}

function comparable(value: string): string {
  return value.normalize('NFC').replace(/\s+/g, '')
}

function failure(
  code: ChapterRewriteError['code'],
  message: string,
): ChapterRewriteParseResult {
  return { ok: false, errors: [{ code, message }] }
}

/** Accepts only a rewrite of exactly this chapter. */
export function parseChapterRewrite(
  raw: string,
  original: DraftChapter,
): ChapterRewriteParseResult {
  if (raw.trim().length === 0) {
    return failure('INVALID_JSON', '還沒有貼上內容。請貼上 AI 回傳的 JSON。')
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return failure(
      'INVALID_JSON',
      'JSON 語法無效。請只貼上純 JSON 物件，不要加入說明文字或 Markdown 程式碼框。',
    )
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return failure('ROOT_OBJECT_REQUIRED', 'AI 重寫回應的最外層必須是 JSON 物件。')
  }

  const root = parsed as Record<string, unknown>
  const errors: ChapterRewriteError[] = unsupportedFieldErrors(root, ROOT_FIELDS, '$')
  if (!Array.isArray(root.chapters) || root.chapters.length === 0) {
    errors.push({ code: 'CHAPTERS_REQUIRED', message: 'chapters 必須是非空陣列。' })
    return { ok: false, errors }
  }
  if (root.chapters.length !== 1) {
    errors.push({
      code: 'CHAPTER_COUNT_MISMATCH',
      message: `重寫一次只能回傳 1 章，目前收到 ${root.chapters.length} 章。`,
    })
    return { ok: false, errors }
  }

  const { chapter, errors: chapterErrors } = parseExchangeChapter(root.chapters[0], 0)
  errors.push(...chapterErrors)
  if (chapter) {
    if (chapter.sequence !== original.sequence) {
      errors.push({
        code: 'SEQUENCE_MISMATCH',
        message: `章號不對：要重寫的是第 ${original.sequence} 章，收到的是第 ${chapter.sequence} 章。`,
      })
    }
    if (comparable(chapter.title) !== comparable(original.title)) {
      errors.push({
        code: 'TITLE_MISMATCH',
        message: `標題不對：應為「${original.title}」，收到「${chapter.title}」。要改標題請直接編輯草稿章節。`,
      })
    }
    const { min, max } = chapterRewriteLengthRange(original)
    const length = proseLength(chapter.prose)
    if (length < min || length > max) {
      errors.push({
        code: 'LENGTH_OUT_OF_RANGE',
        message: `長度不對：這一章應為 ${min} 到 ${max} 字，收到 ${length} 字。`,
      })
    }
  }

  return chapter && errors.length === 0
    ? { ok: true, chapter: { ...chapter, title: original.title } }
    : { ok: false, errors }
}
