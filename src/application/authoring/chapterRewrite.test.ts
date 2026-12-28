import { describe, expect, it } from 'vitest'
import type { Draft, DraftChapter } from '../../domain/authoring/authoringContracts'
import {
  moveDraftChapter,
  replaceDraftChapter,
  restorePreviousDraftChapter,
  updateDraftChapter,
} from '../../domain/authoring/draftEditing'
import { evaluateDraftQuality } from '../../domain/authoring/qualityEvaluator'
import { createEmptyStoryBible } from '../../domain/authoring/storyBible'
import { importChapterRewrite } from './chapterRewriteImport'
import { buildChapterRewritePrompt } from './chapterRewritePromptBuilder'
import { exportDraftJson } from './draftExport'

const LONG = '字'.repeat(6_000)

function createDraft(secondProse: readonly string[] = ['舊的甲段。', '舊的乙段。']): Draft {
  const generated = {
    title: '潮汐檔案',
    categoryLabel: '懸疑',
    chapters: [
      { sequence: 1, title: '第一章：鐘', prose: ['第一章正文。'] },
      {
        sequence: 2,
        title: '第二章：門',
        prose: secondProse,
        metadata: { summary: '舊摘要' },
      },
      { sequence: 3, title: '第三章：潮', prose: ['第三章正文。'] },
    ],
  }
  return { ...generated, status: 'DRAFT', quality: evaluateDraftQuality(generated) }
}

const rewrite = (chapter: object = {}, root: object = {}) =>
  JSON.stringify({
    chapters: [{ sequence: 2, title: '第二章：門', prose: '新的甲段。\n\n新的乙段。', ...chapter }],
    ...root,
  })

const without = (field: string) => {
  const chapter: Record<string, unknown> = { sequence: 2, title: '第二章：門', prose: '新的正文。' }
  delete chapter[field]
  return JSON.stringify({ chapters: [chapter] })
}

async function hash(chapter: DraftChapter): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(JSON.stringify(chapter)),
  )
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16)).join()
}

describe('chapter rewrite import', () => {
  it.each([
    ['nothing pasted', '  \n', 'INVALID_JSON', '還沒有貼上內容'],
    ['not JSON', '第二章：門', 'INVALID_JSON', 'JSON 語法無效'],
    ['JSON in a code fence', `\`\`\`json\n${rewrite()}\n\`\`\``, 'INVALID_JSON', '程式碼框'],
    ['an array', '[]', 'ROOT_OBJECT_REQUIRED', '最外層必須是 JSON 物件'],
    ['no chapters', '{}', 'CHAPTERS_REQUIRED', '非空陣列'],
    ['a publication field', rewrite({}, { bookId: 'x' }), 'UNSUPPORTED_FIELD', '$.bookId'],
    ['an access field', rewrite({ access: 'READABLE' }), 'UNSUPPORTED_FIELD', 'access'],
    [
      'two chapters',
      JSON.stringify({ chapters: [{}, {}] }),
      'CHAPTER_COUNT_MISMATCH',
      '目前收到 2 章',
    ],
    ['another sequence', rewrite({ sequence: 3 }), 'SEQUENCE_MISMATCH', '收到的是第 3 章'],
    ['a text sequence', rewrite({ sequence: '2' }), 'CHAPTER_SEQUENCE_INVALID', '正整數'],
    ['no sequence', without('sequence'), 'CHAPTER_SEQUENCE_INVALID', '正整數'],
    ['another title', rewrite({ title: '第三章：潮' }), 'TITLE_MISMATCH', '應為「第二章：門」'],
    ['a blank title', rewrite({ title: ' ' }), 'CHAPTER_TITLE_REQUIRED', '非空字串'],
    ['blank prose', rewrite({ prose: ' \n\n ' }), 'CHAPTER_PROSE_REQUIRED', '非空字串'],
    ['no prose', without('prose'), 'CHAPTER_PROSE_REQUIRED', '非空字串'],
    ['far too short prose', rewrite({ prose: '短。' }), 'LENGTH_OUT_OF_RANGE', '應為 5 到 5000 字，收到 2 字'],
    ['far too long prose', rewrite({ prose: LONG }), 'LENGTH_OUT_OF_RANGE', '收到 6000 字'],
    ['invalid metadata', rewrite({ metadata: { price: 1 } }), 'CHAPTER_METADATA_INVALID', 'metadata'],
    ['the current text', rewrite({ prose: '舊的甲段。\n\n舊的乙段。' }), 'UNCHANGED', '完全相同'],
    ['the text of another chapter', rewrite({ prose: '第三章正文。' }), 'DRAFT_INVALID', '內容重複'],
  ])('refuses %s and says why', (_, raw, code, reason) => {
    const imported = importChapterRewrite(createDraft(), raw, 2)

    expect(imported.ok).toBe(false)
    if (imported.ok) return
    expect(imported.errors.map((error) => error.code)).toContain(code)
    expect(imported.errors.map((error) => error.message).join('\n')).toContain(reason)
  })

  it('lets a long chapter at most double', () => {
    const draft = createDraft([LONG])
    const length = (count: number) =>
      importChapterRewrite(draft, rewrite({ prose: '新'.repeat(count) }), 2).ok

    expect([2_999, 3_000, 12_000, 12_001].map(length)).toEqual([false, true, true, false])
  })

  it('refuses a chapter the draft no longer has', () => {
    expect(importChapterRewrite(createDraft(), rewrite(), 9)).toMatchObject({
      ok: false,
      errors: [{ code: 'CHAPTER_NOT_FOUND' }],
    })
  })

  it('accepts line endings, spacing in the title and new observations', () => {
    expect(
      importChapterRewrite(
        createDraft(),
        rewrite({
          title: '第二章： 門',
          prose: '新的甲段。\r\n\r\n\r\n新的乙段。',
          metadata: { summary: '新摘要' },
        }),
        2,
      ),
    ).toEqual({
      ok: true,
      version: {
        title: '第二章：門',
        prose: ['新的甲段。', '新的乙段。'],
        metadata: { summary: '新摘要' },
      },
    })
  })
})

describe('replacing and restoring a chapter', () => {
  const version = { title: '第二章：門', prose: ['新的甲段。', '新的乙段。'] }

  it('leaves the hash of every other chapter unchanged, both ways', async () => {
    const draft = createDraft()
    const replaced = replaceDraftChapter(draft, 2, version)
    const restored = restorePreviousDraftChapter(replaced, 2)
    const hashes = (chapters: readonly DraftChapter[]) => Promise.all(chapters.map(hash))
    const [first, second, third] = await hashes(draft.chapters)

    const afterReplace = await hashes(replaced.chapters)
    expect([afterReplace[0], afterReplace[2]]).toEqual([first, third])
    expect(afterReplace[1]).not.toBe(second)
    const afterRestore = await hashes(restored.chapters)
    expect([afterRestore[0], afterRestore[2]]).toEqual([first, third])
    expect(replaced.chapters.map(({ sequence }) => sequence)).toEqual([1, 2, 3])
  })

  it('restores text and observations exactly, and can be undone', () => {
    const draft = createDraft()
    const replaced = replaceDraftChapter(draft, 2, version)
    expect(replaced.chapters[1]).toEqual({
      sequence: 2,
      ...version,
      previousVersion: {
        title: '第二章：門',
        prose: ['舊的甲段。', '舊的乙段。'],
        metadata: { summary: '舊摘要' },
      },
    })

    const restored = restorePreviousDraftChapter(replaced, 2)
    expect(restored.chapters[1]).toEqual({ ...draft.chapters[1], previousVersion: version })
    expect(restorePreviousDraftChapter(restored, 2)).toEqual(replaced)
    expect(restorePreviousDraftChapter(draft, 2)).toBe(draft)
  })

  it('keeps the previous version with its chapter through edits and reordering', () => {
    const replaced = replaceDraftChapter(createDraft(), 2, version)
    const edited = updateDraftChapter(replaced, 2, { prose: ['手動改過。'] })
    const moved = moveDraftChapter(edited, 2, 'up')

    expect(moved.chapters[0]).toEqual({
      sequence: 1,
      title: '第二章：門',
      prose: ['手動改過。'],
      previousVersion: replaced.chapters[1].previousVersion,
    })
    expect(moved.chapters[1].previousVersion).toBeUndefined()
  })

  it('never exports the previous version as part of the draft', () => {
    const exported = exportDraftJson(replaceDraftChapter(createDraft(), 2, version))
    expect(exported).toContain('新的甲段。')
    expect(exported).not.toContain('舊的甲段。')
  })
})

describe('chapter rewrite prompt', () => {
  const spec = { premise: '鐘停了。', genre: '懸疑', instructions: '克制。' }
  const storyBible = { ...createEmptyStoryBible(), worldRules: ['鐘不能倒轉。'] }

  it('asks for exactly one chapter and gives its text, neighbours and limits', () => {
    const built = buildChapterRewritePrompt(createDraft(), spec, 2, storyBible, ' 節奏加快。 ')

    expect(built.ok).toBe(true)
    if (!built.ok) return
    for (const part of [
      'Rewrite only chapter 2',
      '節奏加快。',
      '舊的甲段。',
      '第一章正文。',
      '第三章正文。',
      '鐘不能倒轉。',
      '鐘停了。',
      'between 5 and 5000 characters',
      '"title": "第二章：門"',
    ]) {
      expect(built.prompt).toContain(part)
    }
    expect(buildChapterRewritePrompt(createDraft(), spec, 2, storyBible)).not.toMatchObject({
      prompt: expect.stringContaining("Author's request"),
    })
  })

  it.each([
    ['a missing chapter', createDraft(), 4, '沒有第 4 章'],
    ['a draft that must be fixed first', { ...createDraft(), title: '' }, 2, '必須修正'],
  ])('refuses %s', (_, draft, sequence, reason) => {
    const built = buildChapterRewritePrompt(draft, spec, sequence, storyBible)
    expect(built).toMatchObject({ ok: false, message: expect.stringContaining(reason) })
  })
})
