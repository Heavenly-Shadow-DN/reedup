import type { SchulteCell, SchulteConfig } from './types'

export const LETTERS = 'АБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЭЮЯ'.split('')

export function shuffle<T>(items: T[], rng: () => number = Math.random): T[] {
  const result = [...items]
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1))
    const current = result[i]
    result[i] = result[j]
    result[j] = current
  }
  return result
}

function baseValues(config: SchulteConfig): string[] {
  const total = config.size * config.size
  if (config.content === 'numbers') {
    return Array.from({ length: total }, (_, index) => String(index + 1))
  }
  if (total > LETTERS.length) {
    throw new Error('Для буквенной таблицы не хватает символов')
  }
  return LETTERS.slice(0, total)
}

export function buildTable(
  config: SchulteConfig,
  rng: () => number = Math.random,
): SchulteCell[] {
  return shuffle(baseValues(config), rng).map((value, index) => ({
    id: `${value}-${index}`,
    value,
    index,
  }))
}

export function buildSequence(
  config: SchulteConfig,
  rng: () => number = Math.random,
): string[] {
  const values = baseValues(config)
  if (config.order === 'asc') return values
  if (config.order === 'desc') return [...values].reverse()
  return shuffle(values, rng)
}

export function targetValue(sequence: string[], foundCount: number): string {
  const index = Math.min(Math.max(foundCount, 0), sequence.length - 1)
  return sequence[index]
}
