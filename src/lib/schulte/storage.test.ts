import { beforeEach, describe, expect, it } from 'vitest'
import { loadAttempts, saveAttempt } from './storage'
import type { SchulteAttempt } from './types'

const attempt: SchulteAttempt = {
  id: 'a-1',
  at: 1,
  size: 5,
  content: 'numbers',
  order: 'random',
  durationMs: 12_000,
  mistakes: 0,
}

describe('история Шульте', () => {
  beforeEach(() => localStorage.clear())

  it('сохраняет попытку со случайным порядком', () => {
    saveAttempt(attempt, 'user-1')
    expect(loadAttempts('user-1')).toHaveLength(1)
    expect(loadAttempts('user-1')[0].order).toBe('random')
  })

  it('не показывает историю другому владельцу', () => {
    saveAttempt(attempt, 'user-1')
    expect(loadAttempts('user-2')).toEqual([])
  })

  it('переносит старую общую историю гостю', () => {
    localStorage.setItem('reedup.schulte.attempts.v1', JSON.stringify([{ ...attempt, order: 'desc' }]))
    expect(loadAttempts('guest')).toHaveLength(1)
    expect(localStorage.getItem('reedup.schulte.attempts.v2:guest')).toContain('desc')
  })
})
