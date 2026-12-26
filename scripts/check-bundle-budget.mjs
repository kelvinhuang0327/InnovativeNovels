import fs from 'node:fs'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'

/**
 * Bundle budgets for the production `dist/` output.
 *
 * Measured baseline (2026-12-26, after books and authoring left the first
 * load; `npm run build`):
 *   - largest JS chunk: 423,006 B raw (413.1 KiB; the app shell,
 *     without any prose)
 *   - total JS in dist/assets: 140.9 KiB gzip (node:zlib default level)
 *   - total CSS in dist/assets: 9.9 KiB gzip
 *   - largest book file: 66,866 B raw (65.3 KiB, about 25 KiB gzip)
 *
 * The JS budgets leave roughly 10% headroom, so bundling prose or the
 * authoring screen into the first load again fails the build. A new book only
 * adds a file of its own; its budget is about how long opening it may take,
 * and leaves room for a serial to roughly double.
 * Raising a budget is a deliberate decision: update it here with the new
 * measured baseline in the same commit.
 */
export const BUNDLE_BUDGETS = {
  maxJsChunkBytes: 456 * 1024,
  maxTotalJsGzipBytes: 156 * 1024,
  maxTotalCssGzipBytes: 16 * 1024,
  maxBookFileBytes: 128 * 1024,
}

const isBookFile = ({ name }) => /^book-[\w-]+\.json$/.test(name)

/**
 * Pure budget evaluation over already-measured entries.
 * entries: [{ name, bytes, gzipBytes }] for files under dist/assets.
 * Returns { ok, violations, totals } without touching the filesystem.
 */
export function evaluateBundleBudget(entries, budgets = BUNDLE_BUDGETS) {
  const jsEntries = entries.filter((entry) => entry.name.endsWith('.js'))
  const cssEntries = entries.filter((entry) => entry.name.endsWith('.css'))
  const bookEntries = entries.filter(isBookFile)
  const totals = {
    jsChunkCount: jsEntries.length,
    largestJsChunkBytes: jsEntries.reduce(
      (max, entry) => Math.max(max, entry.bytes),
      0,
    ),
    totalJsGzipBytes: jsEntries.reduce(
      (sum, entry) => sum + entry.gzipBytes,
      0,
    ),
    totalCssGzipBytes: cssEntries.reduce(
      (sum, entry) => sum + entry.gzipBytes,
      0,
    ),
    bookFileCount: bookEntries.length,
    largestBookFileBytes: bookEntries.reduce(
      (max, entry) => Math.max(max, entry.bytes),
      0,
    ),
  }

  const violations = []
  if (jsEntries.length === 0) {
    violations.push('no JavaScript assets found; run `npm run build` first')
  }
  if (totals.largestJsChunkBytes > budgets.maxJsChunkBytes) {
    violations.push(
      `largest JS chunk ${totals.largestJsChunkBytes} B exceeds budget ${budgets.maxJsChunkBytes} B`,
    )
  }
  if (totals.totalJsGzipBytes > budgets.maxTotalJsGzipBytes) {
    violations.push(
      `total JS gzip ${totals.totalJsGzipBytes} B exceeds budget ${budgets.maxTotalJsGzipBytes} B`,
    )
  }
  if (totals.totalCssGzipBytes > budgets.maxTotalCssGzipBytes) {
    violations.push(
      `total CSS gzip ${totals.totalCssGzipBytes} B exceeds budget ${budgets.maxTotalCssGzipBytes} B`,
    )
  }
  for (const { name, bytes } of bookEntries) {
    if (bytes > budgets.maxBookFileBytes) {
      violations.push(
        `book file ${name} ${bytes} B exceeds budget ${budgets.maxBookFileBytes} B`,
      )
    }
  }

  return { ok: violations.length === 0, violations, totals }
}

export function collectDistAssetEntries(assetsDir) {
  if (!fs.existsSync(assetsDir)) {
    return []
  }
  return fs
    .readdirSync(assetsDir, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const content = fs.readFileSync(path.join(assetsDir, entry.name))
      return {
        name: entry.name,
        bytes: content.length,
        gzipBytes: gzipSync(content).length,
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}

function formatKiB(bytes) {
  return `${(bytes / 1024).toFixed(1)} KiB`
}

function main() {
  const assetsDir = path.join(process.cwd(), 'dist', 'assets')
  const entries = collectDistAssetEntries(assetsDir)
  const { ok, violations, totals } = evaluateBundleBudget(entries)

  console.log(
    `Bundle budget: largest JS chunk ${formatKiB(totals.largestJsChunkBytes)}` +
      ` / ${formatKiB(BUNDLE_BUDGETS.maxJsChunkBytes)},` +
      ` total JS gzip ${formatKiB(totals.totalJsGzipBytes)}` +
      ` / ${formatKiB(BUNDLE_BUDGETS.maxTotalJsGzipBytes)},` +
      ` total CSS gzip ${formatKiB(totals.totalCssGzipBytes)}` +
      ` / ${formatKiB(BUNDLE_BUDGETS.maxTotalCssGzipBytes)},` +
      ` largest of ${totals.bookFileCount} book files ${formatKiB(totals.largestBookFileBytes)}` +
      ` / ${formatKiB(BUNDLE_BUDGETS.maxBookFileBytes)}`,
  )

  if (!ok) {
    for (const violation of violations) {
      console.error(`Bundle budget exceeded: ${violation}`)
    }
    process.exit(1)
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main()
}
