import { StaticContentRepository } from '../infrastructure/content/staticContentRepository'

const bookFiles = import.meta.glob('./books/*.json', {
  base: '../infrastructure/content',
  eager: true,
  import: 'default',
}) as Record<string, unknown>

/** The real book files, read without a network. */
export async function readBookFile(bookPath: string): Promise<unknown> {
  if (!(bookPath in bookFiles)) {
    throw new Error(`Unknown book file ${bookPath}`)
  }
  return bookFiles[bookPath]
}

/** A repository in which every book has already been opened once. */
export async function createLoadedContentRepository() {
  const repository = new StaticContentRepository(readBookFile)
  await Promise.all(
    repository
      .listBooks()
      .map(({ book }) => repository.deferredProse.load(book.id)),
  )
  return repository
}
