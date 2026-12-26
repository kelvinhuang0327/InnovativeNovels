const bookFileUrls = import.meta.glob('./books/*.json', {
  eager: true,
  import: 'default',
  query: '?url&no-inline',
}) as Record<string, string>

export type BookFileLoader = (bookPath: string) => Promise<unknown>

async function readJson(response: Response | undefined): Promise<unknown> {
  if (!response?.ok) {
    throw new Error(`Book file is not available (${response?.status ?? 'none'})`)
  }
  return response.json()
}

/**
 * Reads one book file. `fetch` instead of `import()`, because a browser may
 * keep failing a module address that failed once, which would break retrying.
 */
export const fetchBookFile: BookFileLoader = async (bookPath) => {
  const url = bookFileUrls[bookPath]
  if (url === undefined) {
    throw new Error(`Unknown book file ${bookPath}`)
  }

  try {
    return await readJson(await fetch(url))
  } catch (error) {
    // The first visit is not controlled by the service worker yet, but the
    // worker has already stored every book by the time it is installed.
    if (typeof caches === 'undefined') {
      throw error
    }
    return readJson(await caches.match(url))
  }
}
