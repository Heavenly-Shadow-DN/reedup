import { describe, expect, it } from 'vitest'
import { buildPyramidRows, summarizePyramid } from './pyramid'
import type { PyramidAttempt } from './pyramid'

describe('buildPyramidRows', () => {
  it('builds rows with strictly increasing word lengths', () => {
    const rows = buildPyramidRows(5)
    const lengths = rows.map((row) => row.word.length)
    lengths.forEach((length, index) => {
      expect(length).toBeGreaterThanOrEqual(3 + index)
      if (index > 0) expect(length).toBeGreaterThanOrEqual(lengths[index - 1])
    })
    expect(rows).toHaveLength(5)
  })

  it('splits each word into two parts', () => {
    const rows = buildPyramidRows(6)
    rows.forEach((row) => {
      expect(row.left + row.right).toBe(row.word)
      expect(row.left.length).toBeGreaterThan(0)
      expect(row.right.length).toBeGreaterThan(0)
    })
  })

  it('grows gaps with each row', () => {
    const rows = buildPyramidRows(6)
    for (let i = 1; i < rows.length; i += 1) {
      expect(rows[i].gap).toBeGreaterThan(rows[i - 1].gap)
    }
  })

  it('clamps rows to the limits', () => {
    expect(buildPyramidRows(0)).toHaveLength(1)
    expect(buildPyramidRows(100)).toHaveLength(10)
  })

  it('picks different words on repeated builds', () => {
    const first = buildPyramidRows(10).map((row) => row.word)
    const second = buildPyramidRows(10).map((row) => row.word)
    const differing = first.filter((word, index) => word !== second[index])
    expect(differing.length).toBeGreaterThan(0)
  })
})

describe('summarizePyramid', () => {
  const base: Omit<PyramidAttempt, 'id' | 'at' | 'durationMs'> = { rows: 6 }

  it('returns zeros for empty history', () => {
    expect(summarizePyramid([])).toEqual({ count: 0, bestMs: 0, avgMs: 0 })
  })

  it('calculates best and average', () => {
    const attempts: PyramidAttempt[] = [
      { ...base, id: 'a', at: 1, durationMs: 30_000 },
      { ...base, id: 'b', at: 2, durationMs: 20_000 },
    ]
    expect(summarizePyramid(attempts)).toEqual({
      count: 2,
      bestMs: 20_000,
      avgMs: 25_000,
    })
  })
})
