export type PyramidAttempt = {
  id: string
  at: number
  rows: number
  durationMs: number
}

export type PyramidRow = {
  word: string
  left: string
  right: string
  gap: number
}

const WORDS_BY_LENGTH: Record<number, string[]> = {
  3: ['дом', 'кот', 'мяч', 'луч', 'сад', 'час', 'лес', 'сок'],
  4: ['игра', 'врач', 'звук', 'цвет', 'речь', 'тема', 'мост', 'порт'],
  5: ['книга', 'город', 'школа', 'текст', 'время', 'слово', 'буква', 'точка'],
  6: ['солнце', 'зрение', 'вопрос', 'работа', 'пример', 'письмо', 'строка', 'задача'],
  7: ['картина', 'занятие', 'понятие', 'монитор', 'учебник', 'принцип', 'система', 'очередь'],
  8: ['скорость', 'внимание', 'движение', 'страница', 'практика', 'алгоритм', 'обучение', 'характер'],
  9: ['понимание', 'осознание', 'медленный', 'отражение'],
  10: ['тренировка', 'упражнение', 'информация', 'расширение'],
}

export const MIN_ROWS = 3
export const MAX_ROWS = 10
export const BASE_GAP = 14
export const GAP_STEP = 18

export function pyramidWordLength(row: number): number {
  return Math.min(3 + row, 10)
}

function pick<T>(items: T[], rng: () => number = Math.random): T {
  return items[Math.floor(rng() * items.length)]
}

export function buildPyramidRows(
  rows: number,
  rng: () => number = Math.random,
): PyramidRow[] {
  const safeRows = Math.min(Math.max(rows, 1), MAX_ROWS)
  const used = new Set<string>()
  const result: PyramidRow[] = []

  for (let index = 0; index < safeRows; index += 1) {
    const length = pyramidWordLength(index)
    const pool = WORDS_BY_LENGTH[length] ?? []
    const candidates = pool.filter((word) => !used.has(word))
    const word = candidates.length > 0 ? pick(candidates, rng) : `${pick(pool, rng)}${index}`

    used.add(word)

    const split = Math.ceil(word.length / 2)
    result.push({
      word,
      left: word.slice(0, split),
      right: word.slice(split),
      gap: BASE_GAP + index * GAP_STEP,
    })
  }

  return result
}

export function summarizePyramid(attempts: PyramidAttempt[]) {
  if (attempts.length === 0) {
    return { count: 0, bestMs: 0, avgMs: 0 }
  }

  const durations = attempts.map((attempt) => attempt.durationMs)
  const total = durations.reduce((sum, value) => sum + value, 0)

  return {
    count: attempts.length,
    bestMs: Math.min(...durations),
    avgMs: Math.round(total / durations.length),
  }
}
