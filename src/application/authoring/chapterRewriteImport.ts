import type { Draft, DraftChapterVersion } from '../../domain/authoring/authoringContracts'
import {
  parseChapterRewrite,
  type ChapterRewriteError,
} from '../../domain/authoring/chapterRewriteExchange'
import { replaceDraftChapter } from '../../domain/authoring/draftEditing'
import { evaluateDraftQuality } from '../../domain/authoring/qualityEvaluator'
import { proseToParagraphs } from './proseParagraphs'

export type ChapterRewriteImportResult =
  | { readonly ok: true; readonly version: DraftChapterVersion }
  | { readonly ok: false; readonly errors: readonly ChapterRewriteError[] }

function failure(
  code: ChapterRewriteError['code'],
  message: string,
): ChapterRewriteImportResult {
  return { ok: false, errors: [{ code, message }] }
}

/** Checks a pasted rewrite against the current Draft. Changes nothing. */
export function importChapterRewrite(
  draft: Draft,
  raw: string,
  sequence: number,
): ChapterRewriteImportResult {
  const original = draft.chapters.find((chapter) => chapter.sequence === sequence)
  if (!original) {
    return failure('CHAPTER_NOT_FOUND', `草稿裡沒有第 ${sequence} 章。`)
  }

  const parsed = parseChapterRewrite(raw, original)
  if (!parsed.ok) return parsed

  const { title, prose, metadata } = parsed.chapter
  const version: DraftChapterVersion = {
    title,
    prose: proseToParagraphs(prose),
    ...(metadata ? { metadata } : {}),
  }
  if (version.prose.join('\n\n') === original.prose.join('\n\n')) {
    return failure('UNCHANGED', '貼上的正文和目前這一章完全相同，不需要取代。')
  }

  const { hardFailures } = evaluateDraftQuality(
    replaceDraftChapter(draft, sequence, version),
  )
  return hardFailures.length > 0
    ? {
        ok: false,
        errors: hardFailures.map(({ message }) => ({ code: 'DRAFT_INVALID', message })),
      }
    : { ok: true, version }
}
