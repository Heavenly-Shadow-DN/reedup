import type { PyramidAttempt } from './pyramid'
import { readLocal, writeLocal } from '../safeStorage'

const STORAGE_PREFIX = 'reedup.pyramid.attempts.v2'
const LEGACY_KEY = 'reedup.pyramid.attempts.v1'
const MAX_ATTEMPTS = 200

function storageKey(ownerId: string): string {
  return `${STORAGE_PREFIX}:${ownerId}`
}

function isAttempt(value: unknown): value is PyramidAttempt {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Record<string, unknown>
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.at === 'number' &&
    typeof candidate.rows === 'number' &&
    typeof candidate.durationMs === 'number'
  )
}

function parse(raw: string | null): PyramidAttempt[] {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(isAttempt).slice(-MAX_ATTEMPTS)
  } catch {
    return []
  }
}

export function loadPyramidAttempts(ownerId: string): PyramidAttempt[] {
  const stored = parse(readLocal(storageKey(ownerId)))
  if (stored.length > 0) return stored
  // Старая общая история достаётся гостю, а не первому вошедшему пользователю.
  if (ownerId !== 'guest') return []
  const legacy = parse(readLocal(LEGACY_KEY))
  if (legacy.length > 0) writeLocal(storageKey('guest'), JSON.stringify(legacy))
  return legacy
}

export function savePyramidAttempt(attempt: PyramidAttempt, ownerId: string): PyramidAttempt[] {
  const attempts = [...loadPyramidAttempts(ownerId), attempt].slice(-MAX_ATTEMPTS)
  writeLocal(storageKey(ownerId), JSON.stringify(attempts))
  return attempts
}

export function clearPyramidAttempts(ownerId: string): void {
  writeLocal(storageKey(ownerId), '[]')
}
