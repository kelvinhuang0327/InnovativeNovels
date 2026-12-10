import { describe, expect, it } from 'vitest'
import {
  BUNDLE_BUDGETS,
  evaluateBundleBudget,
} from './check-bundle-budget.mjs'

const budgets = {
  maxJsChunkBytes: 1000,
  maxTotalJsGzipBytes: 500,
  maxTotalCssGzipBytes: 100,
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

  it('ships budgets above the measured 2026-12-10 baseline', () => {
    // Baseline: 941,479 B largest chunk, ~345 KiB JS gzip, ~10 KiB CSS gzip.
    expect(BUNDLE_BUDGETS.maxJsChunkBytes).toBeGreaterThan(941479)
    expect(BUNDLE_BUDGETS.maxTotalJsGzipBytes).toBeGreaterThan(345 * 1024)
    expect(BUNDLE_BUDGETS.maxTotalCssGzipBytes).toBeGreaterThan(10 * 1024)
  })
})
