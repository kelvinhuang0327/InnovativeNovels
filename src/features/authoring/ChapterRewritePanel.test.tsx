import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createEmptyAuthoringSession } from '../../application/authoring/authoringSessionDefaults'
import type { DraftChapter } from '../../domain/authoring/authoringContracts'
import { evaluateDraftQuality } from '../../domain/authoring/qualityEvaluator'
import { BrowserPortableProjectFileAdapter } from '../../infrastructure/authoring/browserPortableProjectFileAdapter'
import { loadProductionCatalogContent } from '../../infrastructure/content/catalogContentLoader'
import { LocalStorageAuthoringProjectRepository } from '../../infrastructure/persistence/localStorageAuthoringProjectRepository'
import { AuthoringPreviewScreen } from './AuthoringPreviewScreen'

const generated = {
  title: '合成草稿',
  categoryLabel: '測試',
  chapters: [1, 2, 3].map((sequence) => ({
    sequence,
    title: `標題${sequence}`,
    prose: [`第 ${sequence} 章甲段。`, `第 ${sequence} 章乙段。`],
  })),
}
const rewritten = JSON.stringify({
  chapters: [{ sequence: 2, title: '標題2', prose: '第 2 章甲段。\n\n重寫過的乙段。' }],
})

const production = loadProductionCatalogContent()
const clipboard = { writeText: vi.fn(async () => {}) }
let ids = 0
const createRepository = () =>
  new LocalStorageAuthoringProjectRepository(window.localStorage, () => `id-${++ids}`)

function open() {
  const exported: string[] = []
  render(
    <AuthoringPreviewScreen
      clipboardPort={clipboard}
      gatewayClient={{ generateDraft: vi.fn() }}
      onBack={vi.fn()}
      portableProjectFilePort={
        new BrowserPortableProjectFileAdapter({
          exportFile: async ({ filename, content }) => {
            exported.push(String(content))
            return { status: 'downloaded', filename }
          },
        })
      }
      productionBooks={production.books}
      productionChapterProse={(chapterId) => production.proseByChapterId.get(chapterId)}
      projectRepository={createRepository()}
    />,
  )
  return exported
}

function savedChapters(): readonly DraftChapter[] {
  const loaded = createRepository().load()
  if (!loaded.ok) throw new Error(loaded.message)
  const { activeProjectId, projects } = loaded.store
  return projects.find(({ projectId }) => projectId === activeProjectId)!.session.draft!.chapters
}

const selectChapter = (sequence: number) =>
  fireEvent.change(screen.getByLabelText('要重寫的章節'), { target: { value: String(sequence) } })

function paste(raw: string) {
  fireEvent.change(screen.getByLabelText('重寫結果的 JSON'), { target: { value: raw } })
  fireEvent.click(screen.getByRole('button', { name: '檢查並對照' }))
}

function replaceSecondChapter() {
  selectChapter(2)
  paste(rewritten)
  fireEvent.click(screen.getByRole('button', { name: '確認取代第 2 章' }))
}

beforeEach(() => {
  createRepository().save({
    schemaVersion: 1,
    activeProjectId: 'project-a',
    projects: [
      {
        projectId: 'project-a',
        name: '合成專案',
        session: {
          ...createEmptyAuthoringSession(),
          draft: { ...generated, status: 'DRAFT', quality: evaluateDraftQuality(generated) },
        },
      },
    ],
  })
})

afterEach(() => {
  cleanup()
  window.localStorage.clear()
  vi.clearAllMocks()
})

describe('rewriting one chapter', () => {
  it('copies a prompt for the selected chapter with the request in it', async () => {
    open()
    selectChapter(2)
    fireEvent.change(screen.getByLabelText('這次想怎麼改（選填）'), {
      target: { value: '節奏加快' },
    })
    fireEvent.click(screen.getByRole('button', { name: '產生重寫提示' }))
    const prompt = screen.getByLabelText('產生的重寫提示') as HTMLTextAreaElement
    expect(prompt.value).toContain('Rewrite only chapter 2')
    expect(prompt.value).toContain('節奏加快')

    fireEvent.click(screen.getByRole('button', { name: '複製重寫提示' }))
    expect(await screen.findByText('已複製重寫提示。')).toBeInTheDocument()
    expect(clipboard.writeText).toHaveBeenCalledWith(prompt.value)
  })

  it('compares first, replaces only on confirmation, and survives a reload', () => {
    open()
    const before = savedChapters()
    selectChapter(2)
    paste(rewritten)

    const current = screen.getByRole('group', { name: '目前版本（12 字）' })
    const next = screen.getByRole('group', { name: '重寫版本（13 字）' })
    expect(within(current).getByText('第 2 章乙段。').tagName).toBe('DEL')
    expect(within(next).getByText('重寫過的乙段。').tagName).toBe('INS')
    expect(within(next).getByText('第 2 章甲段。').tagName).toBe('P')
    expect(savedChapters()).toEqual(before)

    fireEvent.click(screen.getByRole('button', { name: '取消，不取代' }))
    expect(screen.queryByRole('button', { name: '確認取代第 2 章' })).not.toBeInTheDocument()
    expect(savedChapters()).toEqual(before)

    replaceSecondChapter()
    expect(screen.getByText(/已取代第 2 章，其他章節沒有變更/)).toBeInTheDocument()
    expect(screen.getByText('品質檢查：需要重新檢查')).toBeInTheDocument()

    cleanup()
    open()
    const after = savedChapters()
    expect(after[1].prose).toEqual(['第 2 章甲段。', '重寫過的乙段。'])
    expect(JSON.stringify([after[0], after[2]])).toBe(JSON.stringify([before[0], before[2]]))

    selectChapter(2)
    fireEvent.click(screen.getByRole('button', { name: '還原第 2 章的上一版' }))
    expect(savedChapters()[1].prose).toEqual(before[1].prose)
    fireEvent.click(screen.getByRole('button', { name: '還原第 2 章的上一版' }))
    expect(savedChapters()).toEqual(after)
  })

  it.each([
    ['broken JSON', '{', 'JSON 語法無效'],
    ['another chapter', rewritten.replace('"sequence":2', '"sequence":3'), '章號不對'],
    ['empty prose', '{"chapters":[{"sequence":2,"title":"標題2","prose":""}]}', '非空字串'],
    ['nothing', '', '還沒有貼上內容'],
  ])('explains why %s cannot replace the chapter', (_, raw, reason) => {
    open()
    const before = savedChapters()
    selectChapter(2)
    paste(raw)

    expect(screen.getByRole('alert')).toHaveTextContent('不能取代第 2 章，草稿沒有變更')
    expect(screen.getByRole('alert')).toHaveTextContent(reason)
    expect(screen.queryByRole('button', { name: '確認取代第 2 章' })).not.toBeInTheDocument()
    expect(savedChapters()).toEqual(before)
  })

  it('checks again when the draft changes while a comparison is open', () => {
    open()
    selectChapter(2)
    paste(rewritten)
    fireEvent.click(screen.getByRole('button', { name: '移除第 1 章' }))

    expect(screen.queryByRole('button', { name: /確認取代/ })).not.toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('標題不對')
  })

  it('keeps the rewrite and its previous version in an exported and imported project', async () => {
    const exported = open()
    replaceSecondChapter()
    const rewrittenChapters = savedChapters()
    fireEvent.click(screen.getByRole('button', { name: '匯出目前專案' }))
    await waitFor(() => expect(exported).toHaveLength(1))

    cleanup()
    window.localStorage.clear()
    open()
    fireEvent.change(screen.getByLabelText('匯入專案檔案'), {
      target: { files: [new File(exported, 'project.json')] },
    })
    await screen.findByDisplayValue('合成草稿')
    expect(savedChapters()).toEqual(rewrittenChapters)
    selectChapter(2)
    fireEvent.click(screen.getByRole('button', { name: '還原第 2 章的上一版' }))
    expect(savedChapters()[1].prose).toEqual(generated.chapters[1].prose)
  })

  it('warns about published chapters and leaves the published book alone', async () => {
    const publishedBefore = JSON.stringify([production.books, [...production.proseByChapterId]])
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    open()
    fireEvent.change(screen.getByLabelText('已發布的書'), { target: { value: 'book-tide-archive' } })
    fireEvent.click(screen.getByRole('button', { name: '續寫已發布的書' }))
    await screen.findByText(/已記錄 book-tide-archive 的內容指紋/)
    const [first] = savedChapters()
    expect(screen.getByText(/這一章已發布/)).toBeInTheDocument()

    paste(
      JSON.stringify({
        chapters: [{ sequence: 1, title: first.title, prose: `新增的開頭。\n\n${first.prose.join('\n\n')}` }],
      }),
    )
    fireEvent.click(screen.getByRole('button', { name: '確認取代第 1 章' }))
    expect(savedChapters()[0].prose[0]).toBe('新增的開頭。')
    expect(JSON.stringify([production.books, [...production.proseByChapterId]])).toBe(publishedBefore)
  })
})
