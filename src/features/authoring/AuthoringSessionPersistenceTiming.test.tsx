import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AuthoringSessionRepository } from '../../application/authoring/authoringSessionRepository'
import type { GeneratedDraft } from '../../domain/authoring/authoringContracts'
import { evaluateDraftQuality } from '../../domain/authoring/qualityEvaluator'
import tideArchiveFixture from '../../infrastructure/content/books/book-tide-archive.json'
import { parseContentBookFixture } from '../../infrastructure/content/catalogContentContract'
import { loadProductionCatalogContent } from '../../infrastructure/content/catalogContentLoader'
import { AuthoringPreviewScreen } from './AuthoringPreviewScreen'

type Session = Parameters<AuthoringSessionRepository['save']>[0]

const liveProduction = loadProductionCatalogContent()

const generatedDraft: GeneratedDraft = {
  title: '合成預覽草稿',
  categoryLabel: '懸疑',
  chapters: [{ sequence: 1, title: '合成第一章', prose: ['一', '二', '三', '四', '五'] }],
}

const extendedPublishedDraftJson = JSON.stringify({
  title: tideArchiveFixture.title,
  genre: tideArchiveFixture.categoryLabel,
  chapters: [
    ...tideArchiveFixture.chapters.slice(0, 3).map((chapter) => ({
      sequence: chapter.sequence,
      title: chapter.title,
      prose: chapter.prose?.join('\n\n') ?? '',
    })),
    ...[4, 5].map((sequence) => ({
      sequence,
      title: `合成第 ${sequence} 章`,
      prose: ['一', '二', '三', '四', '五'].map((p) => `第${sequence}章第${p}段。`).join('\n\n'),
    })),
  ],
})

function createSessionRepository() {
  let session: Session | undefined
  return {
    load: vi.fn(() => session),
    save: vi.fn((next: Session) => {
      session = next
    }),
    clear: vi.fn(() => {
      session = undefined
    }),
  } satisfies AuthoringSessionRepository
}

function renderScreen(
  sessionRepository: AuthoringSessionRepository,
  productionBooks = liveProduction.books,
) {
  const quality = evaluateDraftQuality(generatedDraft)
  render(
    <AuthoringPreviewScreen
      gatewayClient={{
        generateDraft: vi.fn(async () => ({
          ok: true as const,
          draft: { ...generatedDraft, status: 'DRAFT' as const, quality },
          quality,
          providerName: 'deterministic-local-demo',
        })),
      }}
      onBack={vi.fn()}
      productionBooks={productionBooks}
      productionChapterProse={(chapterId) => liveProduction.proseByChapterId.get(chapterId)}
      sessionRepository={sessionRepository}
      validateProductionFixture={(fixture) =>
        parseContentBookFixture(`./books/${fixture.bookId}.json`, fixture)
      }
    />,
  )
}

// Each case finishes with a state update that lands after an await (not in
// the click's own event), so React commits it outside any discrete event.
// The session must already be persisted in that same commit: anything that
// reads storage as soon as the result is on screen (a reload, another tab,
// a test) must not see the previous session.
const asyncTransitions: ReadonlyArray<{
  readonly name: string
  readonly productionBooks?: typeof liveProduction.books
  readonly start: () => Promise<void>
  readonly visible: () => boolean
  readonly persisted: (session: Session | undefined) => void
}> = [
  {
    name: 'published book continuation after fingerprinting',
    start: async () => {
      fireEvent.change(screen.getByLabelText('已發布的書'), {
        target: { value: 'book-tide-archive' },
      })
      fireEvent.click(screen.getByRole('button', { name: '續寫已發布的書' }))
    },
    visible: () => screen.queryByText(/的內容指紋/) !== null,
    persisted: (session) => {
      expect(session?.targetPublishedBookId).toBe('book-tide-archive')
      expect(session?.basePublishedBookFingerprint).toMatch(/^[0-9a-f]{64}$/)
    },
  },
  {
    name: 'gateway draft generation',
    start: async () => {
      fireEvent.change(screen.getByLabelText('故事前提'), {
        target: { value: '合成前提：鐘聲每天少一聲。' },
      })
      fireEvent.click(screen.getByRole('button', { name: '產生草稿預覽' }))
    },
    visible: () => screen.queryByText('草稿／尚未發布') !== null,
    persisted: (session) => {
      expect(session?.draft?.title).toBe('合成預覽草稿')
    },
  },
  {
    name: 'published append candidate preparation',
    productionBooks: liveProduction.books.map((entry) =>
      entry.book.id === 'book-tide-archive'
        ? { ...entry, chapters: entry.chapters.slice(0, 3) }
        : entry,
    ),
    start: async () => {
      fireEvent.change(screen.getByRole('textbox', { name: 'AI 回傳的 JSON' }), {
        target: { value: extendedPublishedDraftJson },
      })
      fireEvent.click(screen.getByRole('button', { name: '匯入草稿' }))
      await screen.findByRole('heading', { name: tideArchiveFixture.title })
      fireEvent.change(screen.getByLabelText('要附加的已發布書籍'), {
        target: { value: 'book-tide-archive' },
      })
      fireEvent.click(screen.getByRole('button', { name: '準備附加新章節' }))
    },
    visible: () => screen.queryByText('附加候選：可以使用') !== null,
    persisted: (session) => {
      expect(session?.publishedAppendCandidate?.targetPublishedBookId).toBe('book-tide-archive')
    },
  },
]

describe('Authoring session persistence timing', () => {
  afterEach(() => {
    cleanup()
    window.localStorage.clear()
  })

  it.each(asyncTransitions)(
    'persists the session in the same commit that shows the $name result',
    async ({ productionBooks, start, visible, persisted }) => {
      const sessionRepository = createSessionRepository()
      renderScreen(sessionRepository, productionBooks)
      await start()
      // waitFor re-checks from a MutationObserver right after the commit
      // that makes the result visible, so this reads storage at that moment.
      const session = await waitFor(() => {
        if (!visible()) throw new Error('result not visible yet')
        return sessionRepository.load()
      })
      persisted(session)
    },
  )
})
