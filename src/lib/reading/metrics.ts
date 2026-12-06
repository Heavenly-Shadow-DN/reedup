const WORD_PATTERN = /[A-Za-zА-Яа-яЁё0-9]+(?:[-'’][A-Za-zА-Яа-яЁё0-9]+)*/g

export function countWords(text: string): number {
  const matches = text.match(WORD_PATTERN)
  return matches ? matches.length : 0
}

export function readingSpeedWpm(words: number, elapsedMs: number): number {
  if (words <= 0 || elapsedMs <= 0) return 0
  return Math.round(words / (elapsedMs / 60_000))
}

export function scoreAnswers(answers: number[], correct: number[]): number {
  return correct.reduce(
    (score, correctIndex, index) => score + (answers[index] === correctIndex ? 1 : 0),
    0,
  )
}
