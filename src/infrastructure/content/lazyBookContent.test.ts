import { createHash } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  listContinueReading,
  needsBookLoad,
  resolveReadingTarget,
} from '../../application/reading/readingUseCases'
import { CONTENT_BOOK_SCHEMA } from '../../domain/catalog/contentBookFixture'
import { bookId, chapterId } from '../../domain/catalog/identifiers'
import { createLoadedContentRepository, readBookFile } from '../../test/bookFiles'
import { loadProductionCatalogContent } from './catalogContentLoader'
import { catalogEntryVitePlugin } from './catalogEntryVitePlugin'
import { fetchBookFile } from './fetchBookFile'
import publishedProseHashes from './publishedProseHashes.json'
import { StaticContentRepository } from './staticContentRepository'

const full = loadProductionCatalogContent()
const TIDE_CITY = 'book-tide-city'
const FIRST_CHAPTER = 'chapter-tide-letter'
const position = (paragraphIndex: number) => ({
  bookId: bookId(TIDE_CITY),
  chapterId: chapterId(FIRST_CHAPTER),
  paragraphIndex,
  chapterProgress: 0.5,
})

describe('published prose', () => {
  // Hashes of the prose readers had before books became separate files. A new
  // chapter needs no entry; changing or losing a published one fails here.
  it.each(Object.entries(publishedProseHashes))(
    'keeps every chapter of %s word for word',
    async (lockedBookId, chapters) => {
      const repository = new StaticContentRepository(readBookFile)
      await repository.deferredProse.load(lockedBookId)

      expect(
        Object.fromEntries(
          Object.keys(chapters).map((id) => [
            id,
            createHash('sha256')
              .update(JSON.stringify(repository.getChapterProse(id)))
              .digest('hex'),
          ]),
        ),
      ).toEqual(chapters)
    },
  )
})

describe('catalog without prose', () => {
  it('lists the same books and chapters as the full files, in the same order', () => {
    expect(new StaticContentRepository().listBooks()).toEqual(full.books)
  })

  it('knows every paragraph count but holds no prose until a book is loaded', async () => {
    const repository = new StaticContentRepository(readBookFile)

    for (const [id, prose] of full.proseByChapterId) {
      expect(repository.deferredProse.paragraphCount(id), id).toBe(prose.length)
      expect(repository.getChapterProse(id), id).toBeUndefined()
    }

    await repository.deferredProse.load(TIDE_CITY)
    const loaded = [...full.proseByChapterId.keys()].filter((id) =>
      repository.getChapterProse(id),
    )
    expect(loaded.sort()).toEqual(
      full.books
        .find(({ book }) => book.id === TIDE_CITY)
        ?.chapters.map(({ id }) => id as string)
        .sort(),
    )
  })

  it.each([
    ['a valid position', 2, 'readable'],
    ['a position past the end of the chapter', 9999, 'invalid-position'],
  ])('checks %s without loading the book', (_, paragraphIndex, status) => {
    const repository = new StaticContentRepository(readBookFile)
    const saved = position(paragraphIndex)

    expect(
      resolveReadingTarget(repository, TIDE_CITY, FIRST_CHAPTER, saved).status,
    ).toBe(status)
    expect(needsBookLoad(repository, saved)).toBe(status === 'readable')
    expect(
      listContinueReading(repository, {
        load: () => saved,
        save: () => undefined,
        listSavedPositions: () => [saved],
      }),
    ).toHaveLength(status === 'readable' ? 1 : 0)
    expect(repository.deferredProse.isLoaded(TIDE_CITY)).toBe(false)
  })

  it('needs no load once the book is in memory', async () => {
    expect(
      needsBookLoad(await createLoadedContentRepository(), position(0)),
    ).toBe(false)
  })

  it('leaves prose out of the catalog import and rejects a malformed book', () => {
    const { transform } = catalogEntryVitePlugin()
    const run = transform as unknown as (
      code: string,
      id: string,
    ) => { code: string } | undefined
    const file = {
      schema: CONTENT_BOOK_SCHEMA,
      bookId: 'book-x',
      catalogSequence: 1,
      title: '書名',
      authorName: '作者',
      categoryLabel: '懸疑',
      description: '簡介',
      chapters: [
        { chapterId: 'a', sequence: 1, title: '一', access: 'READABLE', prose: ['內文甲', '內文乙'] },
        { chapterId: 'b', sequence: 2, title: '二', access: 'LOCKED' },
      ],
    }
    const source = JSON.stringify(file)

    const entry = run(source, '/books/book-x.json?catalog')?.code
    expect(entry).toContain('"paragraphCount":2')
    expect(entry).not.toContain('內文')
    for (const query of ['', '?url&no-inline', '?import', '?catalogue']) {
      expect(run(source, `/books/book-x.json${query}`), query).toBeUndefined()
    }
    expect(() =>
      run(JSON.stringify({ ...file, title: '' }), '/books/book-x.json?catalog'),
    ).toThrow('MALFORMED_VALUE')
  })
})

describe('loading one book', () => {
  it('reads a book file once, however often it is asked for', async () => {
    const readFile = vi.fn(readBookFile)
    const { deferredProse } = new StaticContentRepository(readFile)

    await Promise.all([deferredProse.load(TIDE_CITY), deferredProse.load(TIDE_CITY)])
    await deferredProse.load(TIDE_CITY)

    expect(readFile).toHaveBeenCalledTimes(1)
    expect(readFile).toHaveBeenCalledWith('./books/book-tide-city.json')
  })

  it.each([
    ['cannot be fetched', () => Promise.reject(new TypeError('offline'))],
    ['is an HTML fallback page', () => Promise.reject(new SyntaxError('<'))],
    ['is another book', () => readBookFile('./books/book-ember-crown.json')],
    [
      'has fewer paragraphs than the catalog says',
      async () => {
        const file = structuredClone(
          await readBookFile('./books/book-tide-city.json'),
        ) as { chapters: { prose: string[] }[] }
        file.chapters[0].prose.pop()
        return file
      },
    ],
  ])('fails when the file %s, and succeeds on the next try', async (_, broken) => {
    const readFile = vi.fn(readBookFile).mockImplementationOnce(broken)
    const repository = new StaticContentRepository(readFile)

    await expect(repository.deferredProse.load(TIDE_CITY)).rejects.toThrow()
    expect(repository.deferredProse.isLoaded(TIDE_CITY)).toBe(false)
    expect(repository.getChapterProse(FIRST_CHAPTER)).toBeUndefined()

    await repository.deferredProse.load(TIDE_CITY)
    expect(repository.getChapterProse(FIRST_CHAPTER)).toEqual(
      full.proseByChapterId.get(FIRST_CHAPTER),
    )
  })
})

describe('fetchBookFile', () => {
  const path = './books/book-tide-city.json'
  const json = (body: unknown) => async () => Response.json(body)
  const offline = async () => {
    throw new TypeError('Failed to fetch')
  }

  afterEach(() => vi.unstubAllGlobals())

  it.each([
    ['the network', json('network'), json('cache'), 'network'],
    ['the installed copy when offline', offline, json('cache'), 'cache'],
    [
      'the installed copy when the server no longer has the file',
      async () => new Response('', { status: 404 }),
      json('cache'),
      'cache',
    ],
  ])('reads from %s', async (_, network, cached, expected) => {
    vi.stubGlobal('fetch', vi.fn(network))
    vi.stubGlobal('caches', { match: vi.fn(cached) })

    expect(await fetchBookFile(path)).toBe(expected)
    expect(vi.mocked(fetch).mock.calls[0][0]).toMatch(/book-tide-city\.json/)
  })

  it.each([
    ['nothing is installed', { match: async () => undefined }],
    ['the browser has no cache storage', undefined],
  ])('fails when offline and %s', async (_, storage) => {
    vi.stubGlobal('fetch', vi.fn(offline))
    vi.stubGlobal('caches', storage)

    await expect(fetchBookFile(path)).rejects.toThrow()
  })

  it('fails for a book that does not exist', async () => {
    await expect(fetchBookFile('./books/book-none.json')).rejects.toThrow()
  })
})
