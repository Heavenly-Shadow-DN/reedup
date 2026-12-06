import type { SchulteAttempt } from './types'
import { readLocal, writeLocal } from '../safeStorage'

const STORAGE_PREFIX = 'reedup.schulte.attempts.v2'
const LEGACY_KEY = 'reedup.schulte.attempts.v1'
const MAX_ATTEMPTS = 200

function storageKey(ownerId: string): string {
  return `${STORAGE_PREFIX}:${ownerId}`
}

function isAttempt(value: unknown): value is SchulteAttempt {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Record<string, unknown>
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.at === 'number' &&
    typeof candidate.durationMs === 'number' &&
    typeof candidate.mistakes === 'number' &&
    (candidate.content === 'numbers' || candidate.content === 'letters') &&
    (candidate.order === 'asc' || candidate.order === 'desc' || candidate.order === 'random') &&
    typeof candidate.size === 'number'
  )
}

function parse(raw: string | null): SchulteAttempt[] {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(isAttempt).slice(-MAX_ATTEMPTS)
  } catch {
    return []
  }
}

export function loadAttempts(ownerId: string): SchulteAttempt[] {
  const stored = parse(readLocal(storageKey(ownerId)))
  if (stored.length > 0) return stored
  if (ownerId !== 'guest') return []
  const legacy = parse(readLocal(LEGACY_KEY))
  if (legacy.length > 0) writeLocal(storageKey('guest'), JSON.stringify(legacy))
  return legacy
}

export function saveAttempt(attempt: SchulteAttempt, ownerId: string): SchulteAttempt[] {
  const attempts = [...loadAttempts(ownerId), attempt].slice(-MAX_ATTEMPTS)
  writeLocal(storageKey(ownerId), JSON.stringify(attempts))
  return attempts
}

export function clearAttempts(ownerId: string): void {
  writeLocal(storageKey(ownerId), '[]')
}
