import type { AuthoringSpec, Draft } from '../../domain/authoring/authoringContracts'
import { chapterRewriteLengthRange } from '../../domain/authoring/chapterRewriteExchange'
import { evaluateDraftQuality } from '../../domain/authoring/qualityEvaluator'
import type { StoryBibleV1 } from '../../domain/authoring/storyBible'
import { buildStoryBiblePromptSection } from './storyBiblePrompt'

export type ChapterRewritePromptResult =
  | { readonly ok: true; readonly prompt: string }
  | { readonly ok: false; readonly message: string }

export function buildChapterRewritePrompt(
  draft: Draft,
  spec: AuthoringSpec,
  sequence: number,
  storyBible: StoryBibleV1,
  request = '',
): ChapterRewritePromptResult {
  const chapter = draft.chapters.find((candidate) => candidate.sequence === sequence)
  if (!chapter) {
    return { ok: false, message: `草稿裡沒有第 ${sequence} 章。` }
  }
  if (evaluateDraftQuality(draft).hardFailures.length > 0) {
    return { ok: false, message: '目前草稿有必須修正的問題，請先修正後再重寫。' }
  }

  const { min, max } = chapterRewriteLengthRange(chapter)
  const context = {
    title: draft.title.trim(),
    genre: draft.categoryLabel.trim(),
    premise: spec.premise.trim(),
    instructions: spec.instructions?.trim() || undefined,
    chapterTitles: draft.chapters.map(({ sequence, title }) => ({ sequence, title })),
    // The chapters right before and after are what the rewrite must still fit.
    neighbouringChapters: draft.chapters
      .filter((candidate) => Math.abs(candidate.sequence - sequence) === 1)
      .map((candidate) => ({
        sequence: candidate.sequence,
        title: candidate.title,
        prose: candidate.prose.join('\n\n'),
      })),
  }
  const contract = {
    chapters: [{ sequence, title: chapter.title, prose: '重寫後的完整正文' }],
  }
  const prompt = [
    'Role: Novel Chapter Rewrite Agent',
    '',
    `Rewrite task: Rewrite only chapter ${sequence} of the existing Draft below.`,
    ...(request.trim() ? ['', "Author's request for this rewrite:", request.trim()] : []),
    '',
    'Story context:',
    JSON.stringify(context, null, 2),
    '',
    ...buildStoryBiblePromptSection(storyBible),
    '',
    'Current version of the chapter to rewrite:',
    JSON.stringify(
      { sequence, title: chapter.title, prose: chapter.prose.join('\n\n') },
      null,
      2,
    ),
    '',
    'Required raw JSON output contract:',
    JSON.stringify(contract, null, 2),
    '',
    'Rules:',
    '- Return one JSON object only with the chapters field, holding exactly one chapter.',
    '- Output raw JSON only: no Markdown code fence, no preface, no explanation, and no text after the object.',
    `- Keep sequence ${sequence} and the title exactly as given.`,
    `- Write the complete chapter, between ${min} and ${max} characters of prose not counting spaces. Separate paragraphs with a blank line.`,
    '- Keep the events that the neighbouring chapters depend on. Do not rewrite or return any other chapter.',
    '- The chapter may optionally include metadata: summary, keyEvents, characterStates, setups, payoffs, worldStateChanges, mainGoal, endingHook. Lists contain strings; characterStates maps names to string observations. Omit unavailable observations.',
    '- Do not include BookId, publicationSlug, access, or publication state.',
  ].join('\n')

  return { ok: true, prompt }
}
