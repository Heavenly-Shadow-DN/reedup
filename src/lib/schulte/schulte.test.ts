import { describe, expect, it } from 'vitest'
import { buildSequence, buildTable, shuffle, targetValue } from './generate'
import { formatDuration, summarize } from './stats'
import type { SchulteAttempt, SchulteConfig } from './types'

const config: SchulteConfig = {
  size: 5,
  content: 'numbers',
  order: 'asc',
  centerDot: true,
  shuffleOnClick: false,
}

function seededRng(seed: number): () => number {
  let state = seed
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296
    return state / 4294967296
  }
}

describe('shuffle', () => {
  it('keeps the same items', () => {
    const result = shuffle([1, 2, 3, 4, 5], seededRng(42))
    expect(result).toHaveLength(5)
    expect([...result].sort()).toEqual([1, 2, 3, 4, 5])
  })
})

describe('buildTable', () => {
  it('builds a unique number table', () => {
    const table = buildTable(config, seededRng(7))
    expect(table).toHaveLength(25)
    expect(new Set(table.map((cell) => cell.value)).size).toBe(25)
    expect(table.map((cell) => cell.value).sort((a, b) => Number(a) - Number(b))).toEqual(
      Array.from({ length: 25 }, (_, index) => String(index + 1)),
    )
  })

  it('builds a letter table', () => {
    const table = buildTable(
      { ...config, content: 'letters', size: 5 },
      seededRng(9),
    )
    expect(table).toHaveLength(25)
    expect(new Set(table.map((cell) => cell.value)).size).toBe(25)
  })
})

describe('buildSequence', () => {
  it('counts up for ascending order', () => {
    const sequence = buildSequence(config)
    expect(sequence[0]).toBe('1')
    expect(sequence[24]).toBe('25')
  })

  it('counts down for descending order', () => {
    const sequence = buildSequence({ ...config, order: 'desc' })
    expect(sequence[0]).toBe('25')
    expect(sequence[24]).toBe('1')
  })

  it('keeps the same set for random order', () => {
    const sequence = buildSequence({ ...config, order: 'random' }, seededRng(11))
    expect([...sequence].sort((a, b) => Number(a) - Number(b))).toEqual(
      Array.from({ length: 25 }, (_, index) => String(index + 1)),
    )
  })
})

describe('targetValue', () => {
  it('returns the current sequence item', () => {
    const sequence = buildSequence(config)
    expect(targetValue(sequence, 0)).toBe('1')
    expect(targetValue(sequence, 4)).toBe('5')
  })

  it('clamps after completion', () => {
    const sequence = buildSequence(config)
    expect(targetValue(sequence, 25)).toBe('25')
  })
})

describe('summarize', () => {
  const base: Omit<SchulteAttempt, 'id' | 'at' | 'durationMs'> = {
    size: 5,
    content: 'numbers',
    order: 'asc',
    mistakes: 0,
  }

  it('returns zeros for empty history', () => {
    expect(summarize([])).toEqual({ count: 0, bestMs: 0, avgMs: 0, lastMs: 0 })
  })

  it('calculates best, average and last', () => {
    const attempts: SchulteAttempt[] = [
      { ...base, id: 'a', at: 1, durationMs: 30_000 },
      { ...base, id: 'b', at: 2, durationMs: 20_000 },
      { ...base, id: 'c', at: 3, durationMs: 40_000 },
    ]
    expect(summarize(attempts)).toEqual({
      count: 3,
      bestMs: 20_000,
      avgMs: 30_000,
      lastMs: 40_000,
    })
  })
})

describe('formatDuration', () => {
  it('formats seconds and minutes', () => {
    expect(formatDuration(12_300)).toBe('12,3 с')
    expect(formatDuration(65_000)).toBe('1:05,0')
  })
})
