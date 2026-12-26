import type { Plugin } from 'vite'
import { parseContentBookFixture } from './catalogContentContract.ts'
import { toCatalogEntry } from './catalogEntry.ts'

const CATALOG_ENTRY_ID = /^([^?]+\.json)\?(?:[^#]*&)?catalog(?:[&=]|$)/

/**
 * `books/*.json?catalog` imports a book without its prose, so the catalog can
 * ship in the first load while each book stays a file of its own. The book is
 * validated here, which makes a malformed one fail the build.
 */
export function catalogEntryVitePlugin(): Plugin {
  return {
    name: 'innovative-novels:catalog-entry',
    enforce: 'pre',
    transform(code, id) {
      const bookPath = CATALOG_ENTRY_ID.exec(id)?.[1]
      return bookPath === undefined
        ? undefined
        : {
            code: `export default ${JSON.stringify(
              toCatalogEntry(
                parseContentBookFixture(bookPath, JSON.parse(code)),
              ),
            )}`,
            map: null,
            moduleType: 'js',
          }
    },
  }
}
