import { describe, expect, it } from 'vitest'
import { pwaOptions } from '../vite.config'
import {
  PRECACHE_EXTENSIONS,
  PRECACHE_REQUIREMENTS,
  evaluatePrecacheManifest,
  parsePrecacheEntries,
} from './check-precache-manifest.mjs'

// Mirrors a real `npm run build` dist/ (2026-12-26).
const DIST_FILES = [
  'apple-touch-icon-180x180.png',
  'assets/AuthoringPreviewScreen-nv_bJBiz.js',
  'assets/book-tide-city-BWROsd-z.json',
  'assets/index-B1YIusAV.js',
  'assets/index-D-BafmUk.css',
  'assets/workbox-window.prod.es5-Bd17z0YL.js',
  'favicon.ico',
  'index.html',
  'manifest.webmanifest',
  'maskable-icon-512x512.png',
  'novel-mark.svg',
  'pwa-192x192.png',
  'pwa-512x512.png',
  'pwa-64x64.png',
  'sw.js',
  'workbox-2fbc6a65.js',
]
const PRECACHED = DIST_FILES.filter(
  (file) => file !== 'sw.js' && !file.startsWith('workbox-'),
)
const entriesFor = (urls) =>
  urls.map((url) => ({
    url,
    revision: url.startsWith('assets/') ? null : 'rev',
  }))

describe('evaluatePrecacheManifest', () => {
  it('passes for the built manifest, including duplicate includeAssets entries', () => {
    const entries = entriesFor([...PRECACHED, 'favicon.ico', 'novel-mark.svg'])
    const result = evaluatePrecacheManifest(entries, DIST_FILES)

    expect(result.violations).toEqual([])
    expect(result.ok).toBe(true)
    expect(result.totals).toEqual({
      entryCount: PRECACHED.length + 2,
      uniqueUrlCount: PRECACHED.length,
    })
  })

  it.each(PRECACHE_REQUIREMENTS.map((requirement) => [requirement.kind, requirement]))(
    'fails when the %s is not precached',
    (kind, requirement) => {
      const urls = PRECACHED.filter((url) => !requirement.test(url))
      const result = evaluatePrecacheManifest(
        entriesFor(urls),
        DIST_FILES.filter((file) => !requirement.test(file)),
      )

      expect(result.ok).toBe(false)
      expect(result.violations).toContain(`missing precache entry for ${kind}`)
    },
  )

  it.each([
    ['a precacheable PNG', 'pwa-1024x1024.png', false],
    ['a nested JS chunk', 'assets/chunk-abc123.js', false],
    ['another book', 'assets/book-new-abc123.json', false],
    ['a nested stylesheet', 'assets/extra-abc123.css', false],
    ['the generated service worker', 'sw.js', true],
    ['the generated workbox runtime', 'workbox-deadbeef.js', true],
    ['a source map', 'assets/index-B1YIusAV.js.map', true],
    ['a non-precacheable text file', 'robots.txt', true],
  ])('treats an unlisted dist file that is %s as ok=%s', (_label, file, ok) => {
    const result = evaluatePrecacheManifest(entriesFor(PRECACHED), [
      ...DIST_FILES,
      file,
    ])

    expect(result.ok).toBe(ok)
    if (!ok) {
      expect(result.violations).toEqual([`dist file ${file} is not precached`])
    }
  })

  it('fails when a precached URL has no file in dist/', () => {
    const result = evaluatePrecacheManifest(
      entriesFor([...PRECACHED, 'assets/missing-abc.js']),
      DIST_FILES,
    )

    expect(result.ok).toBe(false)
    expect(result.violations).toEqual([
      'precached URL assets/missing-abc.js has no file in dist/',
    ])
  })

  it('fails closed when there is no manifest', () => {
    const result = evaluatePrecacheManifest([], [])

    expect(result.ok).toBe(false)
    expect(result.violations[0]).toContain('no precache entries')
  })
})

describe('parsePrecacheEntries', () => {
  it.each([
    [
      'minified sw.js',
      'e.precacheAndRoute([{url:"index.html",revision:"abc"},{url:"assets/index-x.js",revision:null}],{})',
    ],
    [
      'unminified sw.js',
      'precacheAndRoute([\n  { "url": "index.html", "revision": "abc" },\n  { "url": "assets/index-x.js", "revision": null }\n], {})',
    ],
  ])('reads url and revision from %s', (_label, source) => {
    expect(parsePrecacheEntries(source)).toEqual([
      { url: 'index.html', revision: 'abc' },
      { url: 'assets/index-x.js', revision: null },
    ])
  })
})

describe('precache contract matches vite.config.ts', () => {
  it('checks the same extensions workbox globs', () => {
    const patterns = pwaOptions.workbox?.globPatterns ?? []
    const globbed = patterns.flatMap((pattern) => {
      const match = /\{([^}]+)\}$/.exec(pattern)
      return match ? match[1].split(',') : []
    })

    expect([...globbed].sort()).toEqual([...PRECACHE_EXTENSIONS].sort())
  })

  const manifest = pwaOptions.manifest || {}
  const configuredFiles = [
    pwaOptions.workbox?.navigateFallback,
    ...(pwaOptions.includeAssets ?? []),
    ...(manifest.icons ?? []).map((icon) => icon.src),
  ].filter(Boolean)

  it.each(configuredFiles)('has a required precache kind for %s', (file) => {
    expect(PRECACHE_REQUIREMENTS.map((requirement) => requirement.file)).toContain(
      file,
    )
  })
})
