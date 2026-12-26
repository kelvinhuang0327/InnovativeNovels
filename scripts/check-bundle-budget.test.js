import { describe, expect, it } from 'vitest'
import {
  BUNDLE_BUDGETS,
  evaluateBundleBudget,
} from './check-bundle-budget.mjs'

const budgets = {
  maxJsChunkBytes: 1000,
  maxTotalJsGzipBytes: 500,
  maxTotalCssGzipBytes: 100,
  maxBookFileBytes: 800,
}

describe('evaluateBundleBudget', () => {
  it('passes when every total is within budget', () => {
    const result = evaluateBundleBudget(
      [
        { name: 'index-abc.js', bytes: 900, gzipBytes: 300 },
        { name: 'vendor-def.js', bytes: 200, gzipBytes: 100 },
        { name: 'index-abc.css', bytes: 400, gzipBytes: 80 },
      ],
      budgets,
    )

    expect(result.ok).toBe(true)
    expect(result.violations).toEqual([])
    expect(result.totals).toEqual({
      jsChunkCount: 2,
      largestJsChunkBytes: 900,
      totalJsGzipBytes: 400,
      totalCssGzipBytes: 80,
      bookFileCount: 0,
      largestBookFileBytes: 0,
    })
  })

  it('fails when a single JS chunk exceeds the chunk budget', () => {
    const result = evaluateBundleBudget(
      [{ name: 'index-abc.js', bytes: 1001, gzipBytes: 100 }],
      budgets,
    )

    expect(result.ok).toBe(false)
    expect(result.violations).toHaveLength(1)
    expect(result.violations[0]).toContain('largest JS chunk')
  })

  it('fails when total JS gzip exceeds budget even if each chunk fits', () => {
    const result = evaluateBundleBudget(
      [
        { name: 'a.js', bytes: 900, gzipBytes: 300 },
        { name: 'b.js', bytes: 900, gzipBytes: 201 },
      ],
      budgets,
    )

    expect(result.ok).toBe(false)
    expect(result.violations).toHaveLength(1)
    expect(result.violations[0]).toContain('total JS gzip')
  })

  it('fails when total CSS gzip exceeds budget', () => {
    const result = evaluateBundleBudget(
      [
        { name: 'index-abc.js', bytes: 100, gzipBytes: 50 },
        { name: 'index-abc.css', bytes: 900, gzipBytes: 101 },
      ],
      budgets,
    )

    expect(result.ok).toBe(false)
    expect(result.violations).toHaveLength(1)
    expect(result.violations[0]).toContain('total CSS gzip')
  })

  it('checks every book file on its own, outside the JS totals', () => {
    const app = { name: 'index-abc.js', bytes: 1000, gzipBytes: 500 }
    const book = (name, bytes) => ({ name, bytes, gzipBytes: bytes })

    const fits = evaluateBundleBudget(
      [app, book('book-a-1.json', 800), book('book-b-2.json', 800)],
      budgets,
    )
    expect(fits.violations).toEqual([])
    expect(fits.totals).toMatchObject({
      bookFileCount: 2,
      largestBookFileBytes: 800,
      totalJsGzipBytes: 500,
    })

    expect(
      evaluateBundleBudget(
        [app, book('book-a-1.json', 801), book('book-b-2.json', 800)],
        budgets,
      ).violations,
    ).toEqual(['book file book-a-1.json 801 B exceeds budget 800 B'])
  })

  it('fails closed when no JavaScript assets were built', () => {
    const result = evaluateBundleBudget([], budgets)

    expect(result.ok).toBe(false)
    expect(result.violations[0]).toContain('no JavaScript assets')
  })

  it('ignores non-JS/CSS assets such as images and source maps', () => {
    const result = evaluateBundleBudget(
      [
        { name: 'index-abc.js', bytes: 100, gzipBytes: 50 },
        { name: 'logo.png', bytes: 999999, gzipBytes: 999999 },
        { name: 'index-abc.js.map', bytes: 999999, gzipBytes: 999999 },
      ],
      budgets,
    )

    expect(result.ok).toBe(true)
    expect(result.totals.jsChunkCount).toBe(1)
  })

  it('ships budgets above the measured 2026-12-26 baseline and below the old one', () => {
    // Baseline: ~414 KiB largest chunk, ~141 KiB JS gzip, ~10 KiB CSS gzip.
    expect(BUNDLE_BUDGETS.maxJsChunkBytes).toBeGreaterThan(414 * 1024)
    expect(BUNDLE_BUDGETS.maxJsChunkBytes).toBeLessThan(600 * 1024)
    expect(BUNDLE_BUDGETS.maxTotalJsGzipBytes).toBeGreaterThan(141 * 1024)
    expect(BUNDLE_BUDGETS.maxTotalJsGzipBytes).toBeLessThan(348 * 1024)
    expect(BUNDLE_BUDGETS.maxTotalCssGzipBytes).toBeGreaterThan(10 * 1024)
    expect(BUNDLE_BUDGETS.maxBookFileBytes).toBeGreaterThan(66866)
  })
})
