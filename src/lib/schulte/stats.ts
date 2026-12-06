import type { SchulteAttempt } from './types'

export type SchulteSummary = {
  count: number
  bestMs: number
  avgMs: number
  lastMs: number
}

export function summarize(attempts: SchulteAttempt[]): SchulteSummary {
  if (attempts.length === 0) {
    return { count: 0, bestMs: 0, avgMs: 0, lastMs: 0 }
  }

  const durations = attempts.map((attempt) => attempt.durationMs)
  const total = durations.reduce((sum, value) => sum + value, 0)

  return {
    count: attempts.length,
    bestMs: Math.min(...durations),
    avgMs: Math.round(total / durations.length),
    lastMs: durations[durations.length - 1],
  }
}

export function formatDuration(ms: number): string {
  if (ms <= 0) return '0,0 с'

  const seconds = ms / 1000
  if (seconds < 60) {
    return `${seconds.toFixed(1).replace('.', ',')} с`
  }

  const minutes = Math.floor(seconds / 60)
  const rest = seconds - minutes * 60
  return `${minutes}:${rest.toFixed(1).padStart(4, '0').replace('.', ',')}`
}
