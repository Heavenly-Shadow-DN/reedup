import { describe, expect, it } from 'vitest'
import { countWords, readingSpeedWpm, scoreAnswers } from './metrics'

describe('countWords', () => {
  it('counts words and ignores punctuation', () => {
    expect(countWords('Привет, мир! Это тест.')).toBe(4)
  })

  it('keeps hyphenated words as one token', () => {
    expect(countWords('чёрно-белый д’Артаньян')).toBe(2)
  })

  it('returns zero for empty text', () => {
    expect(countWords('   ')).toBe(0)
  })
})

describe('readingSpeedWpm', () => {
  it('calculates words per minute', () => {
    expect(readingSpeedWpm(200, 60_000)).toBe(200)
    expect(readingSpeedWpm(100, 30_000)).toBe(200)
  })

  it('returns zero for invalid input', () => {
    expect(readingSpeedWpm(0, 60_000)).toBe(0)
    expect(readingSpeedWpm(100, 0)).toBe(0)
  })
})

describe('scoreAnswers', () => {
  it('counts matching answers', () => {
    expect(scoreAnswers([0, 1, 2], [0, 1, 1])).toBe(2)
  })

  it('treats missing answers as wrong', () => {
    expect(scoreAnswers([0, -1, -1], [0, 1, 2])).toBe(1)
  })
})
