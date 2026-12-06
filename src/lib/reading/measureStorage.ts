import { readLocal, writeLocal } from '../safeStorage'

/** Результат одного замера скорости и понимания текста. */
export interface MeasureAttempt {
  id: string
  at: number
  /** Слов в минуту. */
  wpm: number
  /** Правильных ответов. */
  score: number
  /** Всего вопросов. */
  total: number
  elapsedMs: number
  wordCount: number
  passageId: string
}

const PREFIX = 'reedup.measure.attempts.v1'
const MAX_ATTEMPTS = 200

function storageKey(ownerId: string): string {
  return `${PREFIX}:${ownerId}`
}

function isAttempt(value: unknown): value is MeasureAttempt {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Record<string, unknown>
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.at === 'number' &&
    typeof candidate.wpm === 'number' &&
    typeof candidate.score === 'number' &&
    typeof candidate.total === 'number' &&
    candidate.total > 0 &&
    typeof candidate.elapsedMs === 'number' &&
    typeof candidate.wordCount === 'number' &&
    typeof candidate.passageId === 'string'
  )
}

export function loadMeasureAttempts(ownerId: string): MeasureAttempt[] {
  const raw = readLocal(storageKey(ownerId))
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(isAttempt).slice(-MAX_ATTEMPTS)
  } catch {
    return []
  }
}

export function saveMeasureAttempt(attempt: MeasureAttempt, ownerId: string): MeasureAttempt[] {
  const attempts = [...loadMeasureAttempts(ownerId), attempt].slice(-MAX_ATTEMPTS)
  writeLocal(storageKey(ownerId), JSON.stringify(attempts))
  return attempts
}

export function clearMeasureAttempts(ownerId: string): void {
  writeLocal(storageKey(ownerId), '[]')
}

export function comprehensionPercent(attempt: MeasureAttempt): number {
  if (attempt.total <= 0) return 0
  return Math.round((attempt.score / attempt.total) * 100)
}
