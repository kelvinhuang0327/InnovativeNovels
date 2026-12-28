import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { AuthoringGatewayClient } from '../../application/authoring/authoringGatewayClient'
import type {
  AuthoringProjectStoreV1,
} from '../../application/authoring/authoringProjectRepository'
import { createEmptyAuthoringSession } from '../../application/authoring/authoringSessionDefaults'
import type { TextFileExport } from '../../application/export/textFileExportPort'
import { exportDraftJson } from '../../application/authoring/draftExport'
import type { PortableProjectFilePort } from '../../application/authoring/portableProjectFilePort'
import { evaluateDraftQuality } from '../../domain/authoring/qualityEvaluator'
import { loadProductionCatalogContent } from '../../infrastructure/content/catalogContentLoader'
import { parseContentBookFixture } from '../../infrastructure/content/catalogContentContract'
import { LocalStorageAuthoringProjectRepository } from '../../infrastructure/persistence/localStorageAuthoringProjectRepository'
import { AuthoringPreviewScreen } from './AuthoringPreviewScreen'

function createSession(title: string, canon: string, targetPublishedBookId?: string) {
  const generatedDraft = {
    title,
    categoryLabel: '科幻懸疑',
    chapters: [
      { sequence: 1, title: `${title} 第一章`, prose: ['一', '二', '三', '四', '五'] },
    ],
  }
  return {
    ...createEmptyAuthoringSession(),
    storyBible: {
      characters: [{ name: canon, notes: `${canon} notes` }],
      worldRules: [],
      openThreads: [],
      styleNotes: [],
    },
    draft: {
      ...generatedDraft,
      status: 'DRAFT' as const,
      quality: evaluateDraftQuality(generatedDraft),
    },
    targetPublishedBookId,
    basePublishedBookFingerprint: targetPublishedBookId
      ? 'tide-base-fingerprint'
      : undefined,
  }
}

function createGatewayClient(): AuthoringGatewayClient {
  return {
    generateDraft: vi.fn(async () => ({
      ok: false as const,
      status: 'provider_error' as const,
      message: 'not used',
    })),
  }
}

function createRepository() {
  return new LocalStorageAuthoringProjectRepository(
    window.localStorage,
    () => 'unused-id',
  )
}

function seedStore(repository: LocalStorageAuthoringProjectRepository) {
  const store: AuthoringProjectStoreV1 = {
    schemaVersion: 1,
    activeProjectId: 'project-a',
    projects: [
      {
        projectId: 'project-a',
        name: '潮汐檔案續寫',
        session: createSession('A Draft', 'A canon', 'book-tide-archive'),
      },
      {
        projectId: 'project-b',
        name: '新故事測試',
        session: createSession('B Draft', 'B canon'),
      },
    ],
  }
  expect(repository.save(store)).toBe(true)
}

describe('Authoring project library UI', () => {
  it('exports the draft as an EPUB with the author from the publication details', async () => {
    const repository = createRepository()
    seedStore(repository)
    const exported: TextFileExport[] = []
    const exporter = {
      exportFile: vi.fn(async (file: TextFileExport) => {
        exported.push(file)
        return { status: 'saved' as const, filename: file.filename }
      }),
    }
    render(<AuthoringPreviewScreen gatewayClient={createGatewayClient()} onBack={vi.fn()} projectRepository={repository} textFileExportPort={exporter} />)
    expect(screen.getByText(/作者會寫成「未署名」/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('作者名稱'), { target: { value: '林澄' } })
    expect(screen.getByText(/作者會寫成「林澄」/)).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('草稿標題'), { target: { value: '潮汐/檔案' } })
    const group = screen.getByRole('group', { name: '電子書檔案匯出' })
    const button = within(group).getByRole('button', { name: '匯出 EPUB 電子書' })
    fireEvent.click(button)
    const saved = await within(group).findByRole('status')
    expect(saved).toHaveTextContent('已儲存 潮汐-檔案.epub')
    expect(button).toHaveAccessibleDescription(saved.textContent ?? '')

    expect(exported[0]).toMatchObject({ filename: '潮汐-檔案.epub', mimeType: 'application/epub+zip' })
    const book = Buffer.from(exported[0].content, 'base64').toString('utf8')
    expect(book.startsWith('PK')).toBe(true)
    expect(book).toContain('<dc:title>潮汐/檔案</dc:title>')
    expect(book).toContain('<dc:creator>林澄</dc:creator>')
    expect(book).toContain('urn:innovative-novels:draft:project-a')

    fireEvent.change(screen.getByLabelText('草稿標題'), { target: { value: '' } })
    expect(button).toBeDisabled()
  })

  it('exports editable Draft JSON, preserving the project through cancellation, failure and retry', async () => {
    const repository = createRepository()
    seedStore(repository)
    const exporter = { exportFile: vi.fn()
      .mockResolvedValueOnce({ status: 'cancelled' })
      .mockRejectedValueOnce(new Error('disk failure'))
      .mockResolvedValueOnce({ status: 'saved', filename: 'innovative-novels-draft-A Draft.json' }) }
    const view = render(<AuthoringPreviewScreen gatewayClient={createGatewayClient()} onBack={vi.fn()} projectRepository={repository} textFileExportPort={exporter} />)
    const original = repository.load()
    const button = screen.getByRole('button', { name: '匯出草稿 JSON' })
    const group = screen.getByRole('group', { name: '草稿檔案匯出' })
    fireEvent.click(button)
    const cancelled = await within(group).findByRole('status')
    expect(cancelled).toHaveTextContent('已取消匯出，原有資料保留。')
    expect(button).toHaveAccessibleDescription(cancelled.textContent ?? '')
    expect(screen.getAllByText('已取消匯出，原有資料保留。')).toHaveLength(1)
    fireEvent.click(button)
    const failed = await within(group).findByRole('alert')
    expect(failed).toHaveTextContent('無法匯出檔案')
    expect(within(group).queryByRole('status')).not.toBeInTheDocument()
    expect(button).toHaveAccessibleDescription(failed.textContent ?? '')
    fireEvent.click(button)
    await waitFor(() => expect(button).toBeEnabled())
    const saved = within(group).getByRole('status')
    expect(saved).toHaveTextContent('已儲存 innovative-novels-draft-A Draft.json')
    expect(within(group).queryByRole('alert')).not.toBeInTheDocument()
    expect(button).toHaveAccessibleDescription(saved.textContent ?? '')
    expect(exporter.exportFile).toHaveBeenCalledTimes(3)
    const file = exporter.exportFile.mock.calls[2]?.[0]
    expect(file).toMatchObject({ filename: 'innovative-novels-draft-A Draft.json', mimeType: 'application/json' })
    expect(JSON.parse(file.content)).toMatchObject({ title: 'A Draft', chapters: [{ sequence: 1, prose: '一\n\n二\n\n三\n\n四\n\n五' }] })
    expect(repository.load()).toEqual(original)
    view.unmount()
    render(<AuthoringPreviewScreen gatewayClient={createGatewayClient()} onBack={vi.fn()} projectRepository={repository} />)
    expect(screen.getByLabelText('草稿標題')).toHaveValue('A Draft')
  })

  it('guards a pending project export and reports failure without replacing the active project', async () => {
    const repository = createRepository()
    seedStore(repository)
    let fail: (reason: Error) => void = () => {}
    const download = vi.fn(() => new Promise<never>((_, reject) => { fail = reject }))
    const port: PortableProjectFilePort = { download, read: vi.fn() }
    render(<AuthoringPreviewScreen gatewayClient={createGatewayClient()} onBack={vi.fn()} projectRepository={repository} portableProjectFilePort={port} />)
    const original = repository.load()
    const button = screen.getByRole('button', { name: '匯出目前專案' })
    const group = screen.getByRole('group', { name: '專案檔案匯出' })
    fireEvent.click(button)
    fireEvent.click(button)
    expect(download).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: '匯出草稿 JSON' })).toBeDisabled()
    fail(new Error('write failed'))
    const failed = await within(group).findByRole('alert')
    expect(failed).toHaveTextContent('無法匯出檔案')
    expect(button).toHaveAccessibleDescription(failed.textContent ?? '')
    expect(within(screen.getByRole('group', { name: '草稿檔案匯出' })).queryByRole('alert')).not.toBeInTheDocument()
    expect(button).toBeEnabled()
    expect(repository.load()).toEqual(original)
  })

  it('keeps one result beside the triggering export button when changing between project and draft exports', async () => {
    const repository = createRepository()
    seedStore(repository)
    const projectFilename = 'innovative-novels-project-潮汐檔案續寫.json'
    const download = vi.fn<PortableProjectFilePort['download']>()
      .mockResolvedValueOnce({ status: 'cancelled' })
      .mockResolvedValueOnce({ status: 'saved', filename: projectFilename })
    const textFileExportPort = {
      exportFile: vi.fn(async () => ({ status: 'saved' as const, filename: 'draft.json' })),
    }
    render(<AuthoringPreviewScreen gatewayClient={createGatewayClient()} onBack={vi.fn()} projectRepository={repository} portableProjectFilePort={{ download, read: vi.fn() }} textFileExportPort={textFileExportPort} />)
    const original = repository.load()
    const projectGroup = screen.getByRole('group', { name: '專案檔案匯出' })
    const draftGroup = screen.getByRole('group', { name: '草稿檔案匯出' })
    const projectButton = within(projectGroup).getByRole('button', { name: '匯出目前專案' })

    fireEvent.click(projectButton)
    expect(await within(projectGroup).findByRole('status')).toHaveTextContent('已取消匯出')
    expect(within(draftGroup).queryByRole('status')).not.toBeInTheDocument()
    expect(repository.load()).toEqual(original)

    fireEvent.click(projectButton)
    const projectSaved = await within(projectGroup).findByRole('status')
    expect(projectSaved).toHaveTextContent(`已儲存 ${projectFilename}`)
    expect(projectButton).toHaveAccessibleDescription(projectSaved.textContent ?? '')
    expect(repository.load()).toEqual(original)

    fireEvent.click(within(draftGroup).getByRole('button', { name: '匯出草稿 JSON' }))
    expect(await within(draftGroup).findByRole('status')).toHaveTextContent('已儲存 draft.json')
    expect(within(projectGroup).queryByRole('status')).not.toBeInTheDocument()
    expect(screen.queryByText(`已儲存 ${projectFilename}。可在「檔案」App 的匯出資料夾查看。`)).not.toBeInTheDocument()
    expect(repository.load()).toEqual(original)
  })

  it('does not show a late export result beside a different active project', async () => {
    const repository = createRepository()
    seedStore(repository)
    let complete: (result: { status: 'saved'; filename: string }) => void = () => {}
    const download = vi.fn(() => new Promise<{ status: 'saved'; filename: string }>((resolve) => { complete = resolve }))
    render(<AuthoringPreviewScreen gatewayClient={createGatewayClient()} onBack={vi.fn()} projectRepository={repository} portableProjectFilePort={{ download, read: vi.fn() }} />)
    const original = repository.load()
    const button = screen.getByRole('button', { name: '匯出目前專案' })
    fireEvent.click(button)
    fireEvent.change(screen.getByLabelText('目前專案'), { target: { value: 'project-b' } })
    complete({ status: 'saved', filename: 'project-a.json' })
    await waitFor(() => expect(button).toBeEnabled())
    expect(within(screen.getByRole('group', { name: '專案檔案匯出' })).queryByRole('status')).not.toBeInTheDocument()
    expect(screen.getByLabelText('草稿標題')).toHaveValue('B Draft')
    const after = repository.load()
    expect(after.ok).toBe(true)
    expect(original.ok).toBe(true)
    if (after.ok && original.ok) expect(after.store.projects).toEqual(original.store.projects)
  })
  afterEach(() => {
    cleanup()
    window.localStorage.clear()
  })

  it('isolates A/B sessions, preserves target state, and restores the active project after reload', () => {
    const repository = createRepository()
    seedStore(repository)
    const view = render(
      <AuthoringPreviewScreen
        gatewayClient={createGatewayClient()}
        onBack={vi.fn()}
        projectRepository={repository}
      />,
    )

    expect(screen.getByText('A Draft')).toBeInTheDocument()
    expect(screen.getByDisplayValue('A canon')).toBeInTheDocument()
    expect(screen.queryByText(/損壞的草稿專案/)).not.toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('目前專案'), {
      target: { value: 'project-b' },
    })
    expect(screen.getByText('B Draft')).toBeInTheDocument()
    expect(screen.getByDisplayValue('B canon')).toBeInTheDocument()
    expect(screen.queryByDisplayValue('A canon')).not.toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('草稿標題'), {
      target: { value: 'B Draft Edited' },
    })
    fireEvent.change(screen.getByLabelText('新角色名稱'), {
      target: { value: 'B only character' },
    })
    fireEvent.change(screen.getByLabelText('新角色備註'), {
      target: { value: 'B only notes' },
    })
    fireEvent.click(screen.getByRole('button', { name: '新增角色' }))

    fireEvent.change(screen.getByLabelText('目前專案'), {
      target: { value: 'project-a' },
    })
    expect(screen.getByText('A Draft')).toBeInTheDocument()
    expect(screen.getByDisplayValue('A canon')).toBeInTheDocument()
    expect(screen.queryByText('B Draft Edited')).not.toBeInTheDocument()
    expect(screen.queryByDisplayValue('B only character')).not.toBeInTheDocument()

    const afterEdit = repository.load()
    expect(afterEdit.ok).toBe(true)
    if (afterEdit.ok) {
      const projectA = afterEdit.store.projects.find((project) => project.projectId === 'project-a')
      const projectB = afterEdit.store.projects.find((project) => project.projectId === 'project-b')
      expect(projectA?.session.targetPublishedBookId).toBe('book-tide-archive')
      expect(projectA?.session.basePublishedBookFingerprint).toBe('tide-base-fingerprint')
      expect(projectA?.session.draft?.title).toBe('A Draft')
      expect(projectB?.session.targetPublishedBookId).toBeUndefined()
      expect(projectB?.session.draft?.title).toBe('B Draft Edited')
      expect(projectB?.session.storyBible.characters).toContainEqual({
        name: 'B only character',
        notes: 'B only notes',
      })
    }

    fireEvent.change(screen.getByLabelText('目前專案'), {
      target: { value: 'project-b' },
    })
    view.unmount()
    render(
      <AuthoringPreviewScreen
        gatewayClient={createGatewayClient()}
        onBack={vi.fn()}
        projectRepository={repository}
      />,
    )
    expect(screen.getByLabelText('目前專案')).toHaveValue('project-b')
    expect(screen.getByText('B Draft Edited')).toBeInTheDocument()
    expect(screen.getByDisplayValue('B only character')).toBeInTheDocument()
  })

  it('renames only the active project and creates a clean independent project', () => {
    const repository = createRepository()
    const seeded: AuthoringProjectStoreV1 = {
      schemaVersion: 1,
      activeProjectId: 'project-a',
      projects: [
        {
          projectId: 'project-a',
          name: 'Original',
          session: createSession('Existing Draft', 'Existing canon', 'book-tide-archive'),
        },
      ],
    }
    expect(repository.save(seeded)).toBe(true)
    const view = render(
      <AuthoringPreviewScreen
        gatewayClient={createGatewayClient()}
        onBack={vi.fn()}
        projectRepository={repository}
      />,
    )

    fireEvent.change(screen.getByLabelText('專案名稱'), {
      target: { value: '  Renamed Project  ' },
    })
    fireEvent.click(screen.getByRole('button', { name: '重新命名專案' }))
    expect(screen.getByRole('option', { name: 'Renamed Project' })).toBeInTheDocument()
    expect(screen.getByText('Existing Draft')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('新專案名稱'), {
      target: { value: 'New Blank Project' },
    })
    fireEvent.click(screen.getByRole('button', { name: '新增專案' }))
    expect(screen.getByRole('option', { name: 'New Blank Project' })).toBeInTheDocument()
    expect(screen.queryByText('Existing Draft')).not.toBeInTheDocument()
    expect(screen.getByLabelText('目前專案')).not.toHaveValue('project-a')

    const loaded = repository.load()
    expect(loaded.ok).toBe(true)
    if (loaded.ok) {
      expect(loaded.store.projects).toHaveLength(2)
      expect(loaded.store.projects.find((project) => project.projectId === 'project-a')).toEqual(
        expect.objectContaining({ name: 'Renamed Project' }),
      )
      const blank = loaded.store.projects.find((project) => project.projectId !== 'project-a')
      expect(blank?.session.draft).toBeUndefined()
      expect(blank?.session.storyBible.characters).toHaveLength(0)
      expect(blank?.session.targetPublishedBookId).toBeUndefined()
    }

    view.unmount()
  })

  it('keeps Continue Published Book inside the active project', async () => {
    const repository = createRepository()
    const emptySession = createEmptyAuthoringSession()
    expect(
      repository.save({
        schemaVersion: 1,
        activeProjectId: 'project-a',
        projects: [
          { projectId: 'project-a', name: 'A', session: emptySession },
          { projectId: 'project-b', name: 'B', session: createEmptyAuthoringSession() },
        ],
      }),
    ).toBe(true)
    const production = loadProductionCatalogContent()
    const productionBefore = JSON.stringify(production)

    render(
      <AuthoringPreviewScreen
        gatewayClient={createGatewayClient()}
        onBack={vi.fn()}
        productionBooks={production.books}
        productionChapterProse={(chapterId) => production.proseByChapterId.get(chapterId)}
        projectRepository={repository}
        validateProductionFixture={(fixture) =>
          parseContentBookFixture(`./books/${fixture.bookId}.json`, fixture)
        }
      />,
    )

    fireEvent.change(screen.getByLabelText('已發布的書'), {
      target: { value: 'book-tide-archive' },
    })
    fireEvent.click(screen.getByRole('button', { name: '續寫已發布的書' }))
    expect(await screen.findByRole('heading', { name: '潮汐檔案' })).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 4 })).toHaveLength(10)

    fireEvent.change(screen.getByLabelText('目前專案'), {
      target: { value: 'project-b' },
    })
    expect(screen.queryByRole('heading', { name: '潮汐檔案' })).not.toBeInTheDocument()
    expect(screen.queryByText(/的內容指紋/)).not.toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('目前專案'), {
      target: { value: 'project-a' },
    })
    fireEvent.click(screen.getByRole('button', { name: '產生續寫提示' }))
    expect(
      (screen.getByRole('textbox', {
        name: '產生的續寫提示',
      }) as HTMLTextAreaElement).value,
    ).toContain('starting at sequence 11')

    const loaded = repository.load()
    expect(loaded.ok).toBe(true)
    if (loaded.ok) {
      const projectA = loaded.store.projects.find((project) => project.projectId === 'project-a')
      const projectB = loaded.store.projects.find((project) => project.projectId === 'project-b')
      expect(projectA?.session.targetPublishedBookId).toBe('book-tide-archive')
      expect(projectA?.session.draft?.chapters).toHaveLength(10)
      expect(projectB?.session.targetPublishedBookId).toBeUndefined()
      expect(projectB?.session.draft).toBeUndefined()
    }
    expect(JSON.stringify(production)).toBe(productionBefore)
  })

  it('exports the active project and imports it as a new active project', async () => {
    const ids = ['project-imported']
    const repository = new LocalStorageAuthoringProjectRepository(
      window.localStorage,
      () => ids.shift() ?? 'unexpected-id',
    )
    seedStore(repository)
    const read = vi.fn(async () => ({
      ok: true as const,
      text: String(portableDownload.mock.calls[0]?.[1] ?? ''),
    }))
    const portableDownload = vi.fn()
    const portableProjectFilePort: PortableProjectFilePort = {
      download: portableDownload,
      read,
    }

    render(
      <AuthoringPreviewScreen
        gatewayClient={createGatewayClient()}
        onBack={vi.fn()}
        portableProjectFilePort={portableProjectFilePort}
        projectRepository={repository}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: '匯出目前專案' }))
    expect(portableDownload).toHaveBeenCalledTimes(1)
    expect(portableDownload.mock.calls[0]?.[0]).toBe(
      'innovative-novels-project-潮汐檔案續寫.json',
    )
    const exported = JSON.parse(String(portableDownload.mock.calls[0]?.[1])) as {
      format: string
      version: number
      project: { projectId: string; name: string }
    }
    expect(exported.format).toBe('innovative-novels-authoring-project')
    expect(exported.version).toBe(1)
    expect(exported.project).toMatchObject({
      projectId: 'project-a',
      name: '潮汐檔案續寫',
    })
    await waitFor(() => expect(screen.getByRole('button', { name: '匯出目前專案' })).toBeEnabled())

    fireEvent.change(screen.getByLabelText('匯入專案檔案'), {
      target: { files: [new File(['portable'], 'project.json', { type: 'text/plain' })] },
    })
    await waitFor(() => expect(screen.getByLabelText('目前專案')).toHaveValue('project-imported'))

    const loaded = repository.load()
    expect(loaded.ok).toBe(true)
    if (loaded.ok) {
      expect(loaded.store.projects).toHaveLength(3)
      expect(loaded.store.projects[0]).toEqual(
        expect.objectContaining({ projectId: 'project-a', name: '潮汐檔案續寫' }),
      )
      expect(loaded.store.projects[1]).toEqual(
        expect.objectContaining({ projectId: 'project-b', name: '新故事測試' }),
      )
      expect(loaded.store.projects[2]).toEqual(
        expect.objectContaining({ projectId: 'project-imported', name: '潮汐檔案續寫' }),
      )
    }
  })

  it('shows invalid portable-file errors without mutating the project store', async () => {
    const repository = createRepository()
    seedStore(repository)
    const before = window.localStorage.getItem('innovative-novels:authoring-projects:v1')
    const portableProjectFilePort: PortableProjectFilePort = {
      download: vi.fn(),
      read: vi.fn(async () => ({
        ok: true as const,
        text: '```json\n{}\n```',
      })),
    }

    render(
      <AuthoringPreviewScreen
        gatewayClient={createGatewayClient()}
        onBack={vi.fn()}
        portableProjectFilePort={portableProjectFilePort}
        projectRepository={repository}
      />,
    )

    fireEvent.change(screen.getByLabelText('匯入專案檔案'), {
      target: { files: [new File(['portable'], 'project.json')] },
    })

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '選擇的檔案不是有效的 JSON。',
    )
    expect(window.localStorage.getItem('innovative-novels:authoring-projects:v1')).toBe(before)
    const loaded = repository.load()
    expect(loaded.ok).toBe(true)
    if (loaded.ok) expect(loaded.store.projects).toHaveLength(2)
  })

  it('shows quarantined malformed drafts in the project library without deleting them', () => {
    const repository = createRepository()
    seedStore(repository)
    const malformedProject = {
      projectId: 'project-broken',
      name: 'Broken',
      session: { schemaVersion: 99, draft: { title: '不可遺失的草稿' } },
    }
    const raw = JSON.parse(
      window.localStorage.getItem('innovative-novels:authoring-projects:v1') ?? '{}',
    ) as { projects: unknown[] }
    raw.projects.push(malformedProject)
    window.localStorage.setItem(
      'innovative-novels:authoring-projects:v1',
      JSON.stringify(raw),
    )

    render(
      <AuthoringPreviewScreen
        gatewayClient={createGatewayClient()}
        onBack={vi.fn()}
        projectRepository={repository}
      />,
    )

    expect(screen.getByRole('alert')).toHaveTextContent(
      '有 1 個損壞的草稿專案無法開啟，已隔離保留於本機儲存中，未被刪除；其他專案可正常使用。',
    )
    expect(screen.getByRole('option', { name: '潮汐檔案續寫' })).toBeInTheDocument()
    expect(
      JSON.parse(
        window.localStorage.getItem('innovative-novels:authoring-projects:v1') ?? '{}',
      ).projects,
    ).toContainEqual(malformedProject)
    expect(
      screen.getByRole('button', { name: '匯出隔離草稿備份 JSON' }),
    ).toBeInTheDocument()
  })

  it('exports quarantined drafts as a raw JSON backup and keeps the originals', async () => {
    const repository = createRepository()
    seedStore(repository)
    const malformedProject = {
      projectId: 'project-broken',
      name: 'Broken',
      session: { schemaVersion: 99, draft: { title: '不可遺失的草稿' } },
    }
    const raw = JSON.parse(
      window.localStorage.getItem('innovative-novels:authoring-projects:v1') ?? '{}',
    ) as { projects: unknown[] }
    raw.projects.push(malformedProject)
    window.localStorage.setItem(
      'innovative-novels:authoring-projects:v1',
      JSON.stringify(raw),
    )
    const exporter = {
      exportFile: vi.fn(
        async (input: { filename: string; content: string; mimeType: string }) => {
          void input
          return {
            status: 'saved' as const,
            filename: 'innovative-novels-quarantined-drafts.json',
          }
        },
      ),
    }

    render(
      <AuthoringPreviewScreen
        gatewayClient={createGatewayClient()}
        onBack={vi.fn()}
        projectRepository={repository}
        textFileExportPort={exporter}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: '匯出隔離草稿備份 JSON' }))

    await waitFor(() => expect(exporter.exportFile).toHaveBeenCalledTimes(1))
    const exported = exporter.exportFile.mock.calls[0]?.[0]
    expect(exported).toBeDefined()
    if (!exported) return
    expect(exported.filename).toBe('innovative-novels-quarantined-drafts.json')
    expect(exported.mimeType).toBe('application/json')
    expect(JSON.parse(exported.content)).toEqual({
      schemaVersion: 1,
      kind: 'innovative-novels-quarantined-authoring-projects',
      projects: [malformedProject],
    })
    expect(
      await screen.findByText(/已儲存 innovative-novels-quarantined-drafts\.json/),
    ).toBeInTheDocument()
    expect(
      JSON.parse(
        window.localStorage.getItem('innovative-novels:authoring-projects:v1') ?? '{}',
      ).projects,
    ).toContainEqual(malformedProject)
    expect(screen.getByRole('option', { name: '潮汐檔案續寫' })).toBeInTheDocument()
  })

  it('re-imports a quarantined backup from the UI: recovered draft joins the library, malformed stays quarantined', async () => {
    const repository = createRepository()
    seedStore(repository)
    const malformedProject = {
      projectId: 'project-broken',
      name: 'Broken',
      session: { schemaVersion: 99, draft: { title: '不可遺失的草稿' } },
    }
    const raw = JSON.parse(
      window.localStorage.getItem('innovative-novels:authoring-projects:v1') ?? '{}',
    ) as { projects: Record<string, unknown>[] }
    // A valid entry quarantined only for its duplicate ID is recoverable.
    raw.projects.push({ ...raw.projects[1], name: '回復的草稿' }, malformedProject)
    window.localStorage.setItem(
      'innovative-novels:authoring-projects:v1',
      JSON.stringify(raw),
    )
    const backup = repository.exportQuarantinedProjects()
    expect(backup).toBeDefined()
    const portableProjectFilePort: PortableProjectFilePort = {
      download: vi.fn(),
      read: vi.fn(async () => ({ ok: true as const, text: backup ?? '' })),
    }

    render(
      <AuthoringPreviewScreen
        gatewayClient={createGatewayClient()}
        onBack={vi.fn()}
        portableProjectFilePort={portableProjectFilePort}
        projectRepository={repository}
      />,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('有 2 個損壞的草稿專案')

    const beforePreview = window.localStorage.getItem(
      'innovative-novels:authoring-projects:v1',
    )
    fireEvent.change(screen.getByLabelText('匯入隔離草稿備份檔案'), {
      target: {
        files: [new File(['backup'], 'innovative-novels-quarantined-drafts.json')],
      },
    })

    // Preview first: names/count and per-entry recoverability prediction
    // shown, storage untouched until confirm.
    expect(
      await screen.findByText(/預覽：innovative-novels-quarantined-drafts\.json 共 2 個隔離草稿（回復的草稿（預判可回復）、Broken（預判仍損壞））；預判 1 個可回復、1 個仍損壞/),
    ).toBeInTheDocument()
    expect(
      window.localStorage.getItem('innovative-novels:authoring-projects:v1'),
    ).toBe(beforePreview)
    expect(screen.queryByRole('option', { name: '回復的草稿' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '確認再匯入隔離草稿' }))
    expect(
      await screen.findByText(
        '已再匯入 1 個隔離草稿並加入專案庫；另有 1 個仍損壞，已保留隔離，未被刪除。',
      ),
    ).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.getByLabelText('目前專案')).toHaveValue('unused-id'),
    )
    expect(screen.getByRole('option', { name: '回復的草稿' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: '潮汐檔案續寫' })).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('有 1 個損壞的草稿專案')
    const stored = JSON.parse(
      window.localStorage.getItem('innovative-novels:authoring-projects:v1') ?? '{}',
    ) as { projects: unknown[] }
    expect(stored.projects).toContainEqual(malformedProject)
    const loaded = repository.load()
    expect(loaded.ok).toBe(true)
    if (loaded.ok) {
      expect(loaded.store.projects.map((project) => project.name)).toEqual([
        '潮汐檔案續寫',
        '新故事測試',
        '回復的草稿',
      ])
      expect(loaded.quarantinedProjectCount).toBe(1)
    }
  })

  it('cancelling the quarantined re-import preview leaves storage unchanged', async () => {
    const repository = createRepository()
    seedStore(repository)
    const backup = JSON.stringify({
      schemaVersion: 1,
      kind: 'innovative-novels-quarantined-authoring-projects',
      projects: [{ projectId: 'x', name: '待確認草稿', session: {} }],
    })
    const portableProjectFilePort: PortableProjectFilePort = {
      download: vi.fn(),
      read: vi.fn(async () => ({ ok: true as const, text: backup })),
    }
    render(
      <AuthoringPreviewScreen
        gatewayClient={createGatewayClient()}
        onBack={vi.fn()}
        portableProjectFilePort={portableProjectFilePort}
        projectRepository={repository}
      />,
    )
    const before = window.localStorage.getItem(
      'innovative-novels:authoring-projects:v1',
    )
    fireEvent.change(screen.getByLabelText('匯入隔離草稿備份檔案'), {
      target: { files: [new File(['backup'], 'backup.json')] },
    })
    expect(await screen.findByText(/共 1 個隔離草稿（待確認草稿（預判仍損壞））；預判 0 個可回復、1 個仍損壞/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '取消再匯入' }))
    expect(
      await screen.findByText('已取消再匯入隔離草稿備份；原有專案未變更，未刪除任何資料。'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '確認再匯入隔離草稿' })).not.toBeInTheDocument()
    expect(
      window.localStorage.getItem('innovative-novels:authoring-projects:v1'),
    ).toBe(before)
  })

  it('blocks selecting another quarantined backup while a re-import preview is pending', async () => {
    const repository = createRepository()
    seedStore(repository)
    const backup = JSON.stringify({
      schemaVersion: 1,
      kind: 'innovative-novels-quarantined-authoring-projects',
      projects: [{ projectId: 'x', name: '待確認草稿', session: {} }],
    })
    const portableProjectFilePort: PortableProjectFilePort = {
      download: vi.fn(),
      read: vi.fn(async () => ({ ok: true as const, text: backup })),
    }
    render(
      <AuthoringPreviewScreen
        gatewayClient={createGatewayClient()}
        onBack={vi.fn()}
        portableProjectFilePort={portableProjectFilePort}
        projectRepository={repository}
      />,
    )
    const before = window.localStorage.getItem(
      'innovative-novels:authoring-projects:v1',
    )
    fireEvent.change(screen.getByLabelText('匯入隔離草稿備份檔案'), {
      target: { files: [new File(['backup'], 'backup.json')] },
    })
    expect(await screen.findByText(/預覽：backup\.json 共 1 個隔離草稿/)).toBeInTheDocument()
    // The pending preview must be retried/confirmed or cancelled first;
    // another backup cannot silently replace its retained text.
    expect(screen.getByLabelText('匯入隔離草稿備份檔案')).toBeDisabled()
    expect(
      window.localStorage.getItem('innovative-novels:authoring-projects:v1'),
    ).toBe(before)

    fireEvent.click(screen.getByRole('button', { name: '取消再匯入' }))
    expect(
      await screen.findByText('已取消再匯入隔離草稿備份；原有專案未變更，未刪除任何資料。'),
    ).toBeInTheDocument()
    expect(screen.getByLabelText('匯入隔離草稿備份檔案')).not.toBeDisabled()

    fireEvent.change(screen.getByLabelText('匯入隔離草稿備份檔案'), {
      target: { files: [new File(['backup'], 'other.json')] },
    })
    expect(await screen.findByText(/預覽：other\.json 共 1 個隔離草稿/)).toBeInTheDocument()
    expect(
      window.localStorage.getItem('innovative-novels:authoring-projects:v1'),
    ).toBe(before)
  })

  it('keeps the quarantined re-import preview after a confirm failure so it can be retried', async () => {
    const repository = createRepository()
    seedStore(repository)
    const raw = JSON.parse(
      window.localStorage.getItem('innovative-novels:authoring-projects:v1') ?? '{}',
    ) as { projects: Record<string, unknown>[] }
    raw.projects.push({ ...raw.projects[1], name: '重試回復的草稿' })
    window.localStorage.setItem(
      'innovative-novels:authoring-projects:v1',
      JSON.stringify(raw),
    )
    const backup = repository.exportQuarantinedProjects()
    expect(backup).toBeDefined()
    const portableProjectFilePort: PortableProjectFilePort = {
      download: vi.fn(),
      read: vi.fn(async () => ({ ok: true as const, text: backup ?? '' })),
    }
    // First confirm fails at persistence; the real import runs on retry.
    vi.spyOn(repository, 'importQuarantinedProjects').mockImplementationOnce(
      () => ({
        ok: false as const,
        code: 'PERSISTENCE_FAILED' as const,
        message: 'The quarantined drafts could not be saved.',
      }),
    )
    render(
      <AuthoringPreviewScreen
        gatewayClient={createGatewayClient()}
        onBack={vi.fn()}
        portableProjectFilePort={portableProjectFilePort}
        projectRepository={repository}
      />,
    )
    const before = window.localStorage.getItem(
      'innovative-novels:authoring-projects:v1',
    )
    fireEvent.change(screen.getByLabelText('匯入隔離草稿備份檔案'), {
      target: { files: [new File(['backup'], 'backup.json')] },
    })
    expect(await screen.findByText(/預判 1 個可回復、0 個仍損壞/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '確認再匯入隔離草稿' }))
    expect(
      await screen.findByText(/原有專案未變更；預覽已保留，可直接重試或取消/),
    ).toBeInTheDocument()
    // Preview and backup text survive the failure; storage untouched.
    expect(
      screen.getByRole('button', { name: '確認再匯入隔離草稿' }),
    ).toBeInTheDocument()
    expect(
      window.localStorage.getItem('innovative-novels:authoring-projects:v1'),
    ).toBe(before)

    fireEvent.click(screen.getByRole('button', { name: '確認再匯入隔離草稿' }))
    expect(
      await screen.findByText('已再匯入 1 個隔離草稿並加入專案庫。'),
    ).toBeInTheDocument()
    expect(screen.getByRole('option', { name: '重試回復的草稿' })).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: '確認再匯入隔離草稿' }),
    ).not.toBeInTheDocument()
  })

  it('rejects an unrecognized quarantined backup from the UI without changing projects', async () => {
    const repository = createRepository()
    seedStore(repository)
    const portableProjectFilePort: PortableProjectFilePort = {
      download: vi.fn(),
      read: vi.fn(async () => ({
        ok: true as const,
        text: '{"schemaVersion":1,"kind":"other","projects":[{}]}',
      })),
    }

    render(
      <AuthoringPreviewScreen
        gatewayClient={createGatewayClient()}
        onBack={vi.fn()}
        portableProjectFilePort={portableProjectFilePort}
        projectRepository={repository}
      />,
    )
    // Import stays available even when nothing is currently quarantined.
    const before = window.localStorage.getItem(
      'innovative-novels:authoring-projects:v1',
    )
    fireEvent.change(screen.getByLabelText('匯入隔離草稿備份檔案'), {
      target: { files: [new File(['backup'], 'backup.json')] },
    })

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '無法再匯入隔離草稿備份，原有專案未變更。',
    )
    expect(
      window.localStorage.getItem('innovative-novels:authoring-projects:v1'),
    ).toBe(before)
    const loaded = repository.load()
    expect(loaded.ok).toBe(true)
    if (loaded.ok) expect(loaded.store.projects).toHaveLength(2)
  })

  it('keeps the quarantined re-import preview and its errors visible when switching projects while the backup is being read', async () => {
    const repository = createRepository()
    seedStore(repository)
    const backup = JSON.stringify({
      schemaVersion: 1,
      kind: 'innovative-novels-quarantined-authoring-projects',
      projects: [{ projectId: 'x', name: '待確認草稿', session: {} }],
    })
    type ReadResult = Awaited<ReturnType<PortableProjectFilePort['read']>>
    const resolvers: Array<(result: ReadResult) => void> = []
    const portableProjectFilePort: PortableProjectFilePort = {
      download: vi.fn(),
      read: vi.fn(
        () =>
          new Promise<ReadResult>((resolve) => {
            resolvers.push(resolve)
          }),
      ),
    }
    render(
      <AuthoringPreviewScreen
        gatewayClient={createGatewayClient()}
        onBack={vi.fn()}
        portableProjectFilePort={portableProjectFilePort}
        projectRepository={repository}
      />,
    )

    // A read error that lands after a project switch must still be
    // visible, not silently dropped with the stale request.
    fireEvent.change(screen.getByLabelText('匯入隔離草稿備份檔案'), {
      target: { files: [new File(['backup'], 'backup.json')] },
    })
    expect(resolvers).toHaveLength(1)
    fireEvent.change(screen.getByLabelText('目前專案'), {
      target: { value: 'project-b' },
    })
    resolvers[0]?.({
      ok: false,
      code: 'UNREADABLE_FILE',
      message: '備份檔案讀取失敗測試訊息。',
    })
    expect(
      await screen.findByText('備份檔案讀取失敗測試訊息。'),
    ).toBeInTheDocument()

    // Likewise, a preview that finishes reading after a switch is
    // retained for explicit confirm/cancel; nothing is written yet.
    fireEvent.change(screen.getByLabelText('匯入隔離草稿備份檔案'), {
      target: { files: [new File(['backup'], 'other.json')] },
    })
    expect(resolvers).toHaveLength(2)
    fireEvent.change(screen.getByLabelText('目前專案'), {
      target: { value: 'project-a' },
    })
    resolvers[1]?.({ ok: true, text: backup })
    expect(
      await screen.findByText(/預覽：other\.json 共 1 個隔離草稿/),
    ).toBeInTheDocument()
    const loaded = repository.load()
    expect(loaded.ok).toBe(true)
    if (loaded.ok) {
      expect(loaded.store.projects.map((project) => project.name)).toEqual([
        '潮汐檔案續寫',
        '新故事測試',
      ])
      expect(loaded.quarantinedProjectCount ?? 0).toBe(0)
    }

    fireEvent.click(screen.getByRole('button', { name: '取消再匯入' }))
    expect(
      await screen.findByText(
        '已取消再匯入隔離草稿備份；原有專案未變更，未刪除任何資料。',
      ),
    ).toBeInTheDocument()
  })

  it('keeps already-shown quarantined feedback visible when switching projects afterwards', async () => {
    const repository = createRepository()
    seedStore(repository)
    const portableProjectFilePort: PortableProjectFilePort = {
      download: vi.fn(),
      read: vi.fn(async () => ({
        ok: true as const,
        text: '{"schemaVersion":1,"kind":"other","projects":[{}]}',
      })),
    }
    render(
      <AuthoringPreviewScreen
        gatewayClient={createGatewayClient()}
        onBack={vi.fn()}
        portableProjectFilePort={portableProjectFilePort}
        projectRepository={repository}
      />,
    )
    fireEvent.change(screen.getByLabelText('匯入隔離草稿備份檔案'), {
      target: { files: [new File(['backup'], 'backup.json')] },
    })
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '無法再匯入隔離草稿備份，原有專案未變更。',
    )

    // The alert is library-scoped, not tied to the active project:
    // switching afterwards must not silently drop it.
    fireEvent.change(screen.getByLabelText('目前專案'), {
      target: { value: 'project-b' },
    })
    expect(screen.getByRole('alert')).toHaveTextContent(
      '無法再匯入隔離草稿備份，原有專案未變更。',
    )
    const loaded = repository.load()
    expect(loaded.ok).toBe(true)
    if (loaded.ok) {
      expect(loaded.store.activeProjectId).toBe('project-b')
      expect(loaded.store.projects).toHaveLength(2)
    }
  })

  it('imports a quarantined backup only once on a double confirm, and a stale cancel cannot overwrite the success feedback', async () => {
    const repository = createRepository()
    seedStore(repository)
    const raw = JSON.parse(
      window.localStorage.getItem('innovative-novels:authoring-projects:v1') ?? '{}',
    ) as { projects: Record<string, unknown>[] }
    raw.projects.push({ ...raw.projects[1], name: '回復的草稿' })
    window.localStorage.setItem(
      'innovative-novels:authoring-projects:v1',
      JSON.stringify(raw),
    )
    const backup = repository.exportQuarantinedProjects()
    expect(backup).toBeDefined()
    const importSpy = vi.spyOn(repository, 'importQuarantinedProjects')
    const portableProjectFilePort: PortableProjectFilePort = {
      download: vi.fn(),
      read: vi.fn(async () => ({ ok: true as const, text: backup ?? '' })),
    }
    render(
      <AuthoringPreviewScreen
        gatewayClient={createGatewayClient()}
        onBack={vi.fn()}
        portableProjectFilePort={portableProjectFilePort}
        projectRepository={repository}
      />,
    )
    fireEvent.change(screen.getByLabelText('匯入隔離草稿備份檔案'), {
      target: { files: [new File(['backup'], 'backup.json')] },
    })
    expect(await screen.findByText(/預覽：backup\.json 共 1 個隔離草稿/)).toBeInTheDocument()

    const confirmButton = screen.getByRole('button', { name: '確認再匯入隔離草稿' })
    const cancelButton = screen.getByRole('button', { name: '取消再匯入' })
    fireEvent.click(confirmButton)
    // Stale second confirm / cancel after success must be no-ops: the
    // preview is consumed synchronously, not only via state.
    fireEvent.click(confirmButton)
    fireEvent.click(cancelButton)

    expect(
      await screen.findByText('已再匯入 1 個隔離草稿並加入專案庫。'),
    ).toBeInTheDocument()
    expect(importSpy).toHaveBeenCalledTimes(1)
    const loaded = repository.load()
    expect(loaded.ok).toBe(true)
    if (loaded.ok) {
      expect(loaded.store.projects.map((project) => project.name)).toEqual([
        '潮汐檔案續寫',
        '新故事測試',
        '回復的草稿',
      ])
      expect(loaded.quarantinedProjectCount ?? 0).toBe(0)
    }
  })

  it('guards backup selection by the synchronous pending preview, so selecting right after cancel is not falsely blocked', async () => {
    const repository = createRepository()
    seedStore(repository)
    const backup = JSON.stringify({
      schemaVersion: 1,
      kind: 'innovative-novels-quarantined-authoring-projects',
      projects: [{ projectId: 'x', name: '待確認草稿', session: {} }],
    })
    const read = vi.fn(async () => ({ ok: true as const, text: backup }))
    const portableProjectFilePort: PortableProjectFilePort = {
      download: vi.fn(),
      read,
    }
    render(
      <AuthoringPreviewScreen
        gatewayClient={createGatewayClient()}
        onBack={vi.fn()}
        portableProjectFilePort={portableProjectFilePort}
        projectRepository={repository}
      />,
    )
    const before = window.localStorage.getItem(
      'innovative-novels:authoring-projects:v1',
    )
    const input = screen.getByLabelText('匯入隔離草稿備份檔案')
    fireEvent.change(input, {
      target: { files: [new File(['backup'], 'backup.json')] },
    })
    expect(await screen.findByText(/預覽：backup\.json 共 1 個隔離草稿/)).toBeInTheDocument()
    expect(read).toHaveBeenCalledTimes(1)

    // While the preview is truly pending, selecting another backup is
    // blocked without reading it or replacing the retained preview.
    fireEvent.change(input, {
      target: { files: [new File(['backup'], 'other.json')] },
    })
    expect(
      await screen.findByText(/已有待確認的再匯入預覽/),
    ).toBeInTheDocument()
    expect(read).toHaveBeenCalledTimes(1)
    expect(screen.getByText(/預覽：backup\.json 共 1 個隔離草稿/)).toBeInTheDocument()

    // Cancel consumes the preview synchronously; selecting another
    // backup in the same batch (before React re-renders) must not be
    // falsely blocked by the stale pending state or overwrite the
    // cancel feedback with the pending-preview alert.
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: '取消再匯入' }))
      fireEvent.change(input, {
        target: { files: [new File(['backup'], 'other.json')] },
      })
    })
    expect(
      await screen.findByText(/預覽：other\.json 共 1 個隔離草稿/),
    ).toBeInTheDocument()
    expect(read).toHaveBeenCalledTimes(2)
    expect(screen.queryByText(/已有待確認的再匯入預覽/)).not.toBeInTheDocument()
    expect(
      window.localStorage.getItem('innovative-novels:authoring-projects:v1'),
    ).toBe(before)
  })

  it('blocks quarantined backup selection and confirm by synchronous submitting state, retaining the preview', async () => {
    const repository = createRepository()
    seedStore(repository)
    const raw = JSON.parse(
      window.localStorage.getItem('innovative-novels:authoring-projects:v1') ?? '{}',
    ) as { projects: Record<string, unknown>[] }
    raw.projects.push({ ...raw.projects[1], name: '回復的草稿' })
    window.localStorage.setItem(
      'innovative-novels:authoring-projects:v1',
      JSON.stringify(raw),
    )
    const backup = repository.exportQuarantinedProjects()
    expect(backup).toBeDefined()
    const importSpy = vi.spyOn(repository, 'importQuarantinedProjects')
    const read = vi.fn(async () => ({ ok: true as const, text: backup ?? '' }))
    const portableProjectFilePort: PortableProjectFilePort = {
      download: vi.fn(),
      read,
    }
    // Controllable generation so submitting stays in flight across the
    // stale same-batch selection / confirm below.
    const generations: Array<
      (result: { ok: false; status: 'provider_error'; message: string }) => void
    > = []
    const gatewayClient: AuthoringGatewayClient = {
      generateDraft: vi.fn(
        () =>
          new Promise<{ ok: false; status: 'provider_error'; message: string }>(
            (resolve) => generations.push(resolve),
          ),
      ),
    }
    render(
      <AuthoringPreviewScreen
        gatewayClient={gatewayClient}
        onBack={vi.fn()}
        portableProjectFilePort={portableProjectFilePort}
        projectRepository={repository}
      />,
    )
    const submitForm = () => {
      const form = screen
        .getByRole('button', { name: /產生草稿預覽|產生中/ })
        .closest('form')
      expect(form).not.toBeNull()
      fireEvent.submit(form as HTMLFormElement)
    }
    const finishGeneration = async () => {
      await act(async () => {
        generations.shift()?.({
          ok: false,
          status: 'provider_error',
          message: 'not used',
        })
      })
      expect(
        await screen.findByRole('button', { name: '產生草稿預覽' }),
      ).toBeEnabled()
    }

    // Selecting a backup in the same batch as submitting must not be
    // silently dropped via the stale isSubmitting state: it is blocked
    // with feedback and the file is not read.
    const input = screen.getByLabelText('匯入隔離草稿備份檔案')
    act(() => {
      submitForm()
      fireEvent.change(input, {
        target: { files: [new File(['backup'], 'backup.json')] },
      })
    })
    expect(await screen.findByText(/未讀取所選備份/)).toBeInTheDocument()
    expect(read).not.toHaveBeenCalled()
    await finishGeneration()

    fireEvent.change(input, {
      target: { files: [new File(['backup'], 'backup.json')] },
    })
    expect(await screen.findByText(/預覽：backup\.json 共 1 個隔離草稿/)).toBeInTheDocument()

    // Confirming in the same batch as submitting must not import while
    // generation is in flight (its result would land on the recovered
    // project); the preview is retained for retry.
    act(() => {
      submitForm()
      fireEvent.click(screen.getByRole('button', { name: '確認再匯入隔離草稿' }))
    })
    expect(
      await screen.findByText(/預覽已保留，可稍後重試確認或取消/),
    ).toBeInTheDocument()
    expect(importSpy).not.toHaveBeenCalled()
    expect(screen.getByText(/預覽：backup\.json 共 1 個隔離草稿/)).toBeInTheDocument()
    await finishGeneration()

    fireEvent.click(screen.getByRole('button', { name: '確認再匯入隔離草稿' }))
    expect(
      await screen.findByText('已再匯入 1 個隔離草稿並加入專案庫。'),
    ).toBeInTheDocument()
    expect(importSpy).toHaveBeenCalledTimes(1)
  })

  it('retains a pending draft-file preview across a quarantined re-import confirm', async () => {
    let nextId = 0
    const repository = new LocalStorageAuthoringProjectRepository(
      window.localStorage,
      () => `retained-${++nextId}`,
    )
    seedStore(repository)
    const raw = JSON.parse(
      window.localStorage.getItem('innovative-novels:authoring-projects:v1') ?? '{}',
    ) as { projects: Record<string, unknown>[] }
    raw.projects.push({ ...raw.projects[1], name: '回復的草稿' })
    window.localStorage.setItem(
      'innovative-novels:authoring-projects:v1',
      JSON.stringify(raw),
    )
    const backup = repository.exportQuarantinedProjects()
    expect(backup).toBeDefined()
    const draftText = exportDraftJson(createSession('B Draft', 'B canon').draft)
    const portableProjectFilePort: PortableProjectFilePort = {
      download: vi.fn(),
      read: vi.fn(async (file: File) => ({
        ok: true as const,
        text: file.name === 'draft.json' ? draftText : (backup ?? ''),
      })),
    }
    render(
      <AuthoringPreviewScreen
        gatewayClient={createGatewayClient()}
        onBack={vi.fn()}
        portableProjectFilePort={portableProjectFilePort}
        projectRepository={repository}
      />,
    )

    // A pending draft-file preview coexists with the quarantined
    // re-import preview; confirming the re-import switches to the
    // recovered project and must not silently discard the draft
    // preview (the user would have to re-select the draft file).
    fireEvent.change(screen.getByLabelText('匯入專案檔案'), {
      target: { files: [new File(['draft'], 'draft.json')] },
    })
    expect(
      await screen.findByRole('region', { name: '草稿 JSON 還原預覽' }),
    ).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('匯入隔離草稿備份檔案'), {
      target: { files: [new File(['backup'], 'backup.json')] },
    })
    expect(
      await screen.findByText(/預覽：backup\.json 共 1 個隔離草稿/),
    ).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '確認再匯入隔離草稿' }))
    expect(
      await screen.findByText('已再匯入 1 個隔離草稿並加入專案庫。'),
    ).toBeInTheDocument()
    expect(screen.getByLabelText('草稿標題')).toHaveValue('B Draft')
    const draftPreview = screen.getByRole('region', {
      name: '草稿 JSON 還原預覽',
    })
    expect(within(draftPreview).getByText('B Draft')).toBeInTheDocument()

    // The retained preview is still confirmable afterwards.
    fireEvent.click(
      within(draftPreview).getByRole('button', { name: '確認另存新專案' }),
    )
    await waitFor(() =>
      expect(
        screen.queryByRole('region', { name: '草稿 JSON 還原預覽' }),
      ).not.toBeInTheDocument(),
    )
    const loaded = repository.load()
    expect(loaded.ok).toBe(true)
    if (loaded.ok) {
      expect(loaded.store.projects).toHaveLength(4)
    }
  })
})
