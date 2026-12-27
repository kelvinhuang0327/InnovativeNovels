import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Service Worker precache contract for the production `dist/` output.
 *
 * workbox-build globs `dist/` to build the precache manifest in `dist/sw.js`.
 * A change to its glob dependency (or to `workbox.globPatterns`) can silently
 * drop files from offline reading, so the build fails when:
 *   - a required file kind below is missing from the manifest,
 *   - a precached URL has no file in `dist/`,
 *   - a `dist/` file with a precacheable extension is not precached.
 *
 * PRECACHE_EXTENSIONS must match `workbox.globPatterns` in vite.config.ts and
 * every icon / includeAssets file there must have a row below; the unit test
 * checks both against the real config.
 */
export const PRECACHE_EXTENSIONS = [
  'js',
  'css',
  'html',
  'ico',
  'json',
  'png',
  'svg',
  'webmanifest',
]

const exact = (file) => (url) => url === file

export const PRECACHE_REQUIREMENTS = [
  { kind: 'app shell HTML', file: 'index.html', test: exact('index.html') },
  {
    kind: 'app JavaScript',
    test: (url) => /^assets\/index-[\w-]+\.js$/.test(url),
  },
  {
    kind: 'authoring screen JavaScript',
    test: (url) => /^assets\/AuthoringPreviewScreen-[\w-]+\.js$/.test(url),
  },
  {
    kind: 'book prose JSON',
    test: (url) => /^assets\/book-[\w-]+\.json$/.test(url),
  },
  {
    kind: 'workbox-window JavaScript',
    test: (url) => /^assets\/workbox-window\.[\w.-]+\.js$/.test(url),
  },
  { kind: 'stylesheet', test: (url) => /^assets\/[\w.-]+\.css$/.test(url) },
  {
    kind: 'web app manifest',
    file: 'manifest.webmanifest',
    test: exact('manifest.webmanifest'),
  },
  { kind: 'favicon', file: 'favicon.ico', test: exact('favicon.ico') },
  {
    kind: 'apple touch icon',
    file: 'apple-touch-icon-180x180.png',
    test: exact('apple-touch-icon-180x180.png'),
  },
  {
    kind: 'brand mark SVG',
    file: 'novel-mark.svg',
    test: exact('novel-mark.svg'),
  },
  {
    kind: 'PWA icon 192',
    file: 'pwa-192x192.png',
    test: exact('pwa-192x192.png'),
  },
  {
    kind: 'PWA icon 512',
    file: 'pwa-512x512.png',
    test: exact('pwa-512x512.png'),
  },
  {
    kind: 'maskable icon 512',
    file: 'maskable-icon-512x512.png',
    test: exact('maskable-icon-512x512.png'),
  },
]

/** Files vite-plugin-pwa writes itself and never precaches. */
const GENERATED_SW_FILES = [/^sw\.js$/, /^workbox-[\w-]+\.js$/]

/** Extract `{ url, revision }` entries from a generated (minified) sw.js. */
export function parsePrecacheEntries(swSource) {
  const pattern = /\{\s*"?url"?\s*:\s*"([^"]+)"\s*,\s*"?revision"?\s*:\s*(?:"([^"]*)"|null)\s*\}/g
  return [...swSource.matchAll(pattern)].map((match) => ({
    url: match[1],
    revision: match[2] ?? null,
  }))
}

/**
 * Pure evaluation of a precache manifest against the files in dist/.
 * entries: [{ url, revision }]; distFiles: dist-relative POSIX paths.
 */
export function evaluatePrecacheManifest(
  entries,
  distFiles,
  requirements = PRECACHE_REQUIREMENTS,
  extensions = PRECACHE_EXTENSIONS,
) {
  const urls = new Set(entries.map((entry) => entry.url))
  const files = new Set(distFiles)
  const violations = []

  if (entries.length === 0) {
    violations.push('no precache entries found in dist/sw.js; run `npm run build` first')
  }
  for (const requirement of requirements) {
    if (![...urls].some(requirement.test)) {
      violations.push(`missing precache entry for ${requirement.kind}`)
    }
  }
  for (const url of [...urls].sort()) {
    if (!files.has(url)) {
      violations.push(`precached URL ${url} has no file in dist/`)
    }
  }
  const extensionPattern = new RegExp(`\\.(${extensions.join('|')})$`)
  for (const file of [...files].sort()) {
    const generated = GENERATED_SW_FILES.some((pattern) => pattern.test(file))
    if (!generated && extensionPattern.test(file) && !urls.has(file)) {
      violations.push(`dist file ${file} is not precached`)
    }
  }

  return {
    ok: violations.length === 0,
    violations,
    totals: { entryCount: entries.length, uniqueUrlCount: urls.size },
  }
}

export function collectDistFiles(distDir, prefix = '') {
  if (!fs.existsSync(distDir)) {
    return []
  }
  return fs
    .readdirSync(distDir, { withFileTypes: true })
    .flatMap((entry) => {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name
      if (entry.isDirectory()) {
        return collectDistFiles(path.join(distDir, entry.name), relative)
      }
      return entry.isFile() ? [relative] : []
    })
    .sort()
}

function main() {
  const distDir = path.join(process.cwd(), 'dist')
  const swPath = path.join(distDir, 'sw.js')
  const entries = fs.existsSync(swPath)
    ? parsePrecacheEntries(fs.readFileSync(swPath, 'utf8'))
    : []
  const { ok, violations, totals } = evaluatePrecacheManifest(
    entries,
    collectDistFiles(distDir),
  )

  console.log(
    `Precache manifest: ${totals.entryCount} entries, ${totals.uniqueUrlCount} unique URLs,` +
      ` ${PRECACHE_REQUIREMENTS.length} required kinds`,
  )

  if (!ok) {
    for (const violation of violations) {
      console.error(`Precache manifest check failed: ${violation}`)
    }
    process.exit(1)
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main()
}
