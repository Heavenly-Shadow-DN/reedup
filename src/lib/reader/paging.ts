import type { BookChapter } from './parse'

/** Смещение между страницами в колонках: ширина страницы + зазор. */
export function pageOffset(viewport: number, gap: number): number {
  return viewport + gap
}

/**
 * Число страниц, которое занимает текст при колоночной вёрстке.
 * scrollWidth — полная ширина колонок, viewport — ширина одной колонки.
 */
export function pageCount(scrollWidth: number, viewport: number, gap: number): number {
  if (viewport <= 0 || scrollWidth <= viewport) return 1
  return Math.max(1, Math.ceil((scrollWidth - viewport) / pageOffset(viewport, gap)) + 1)
}

/**
 * Число страниц при шаге скролла, равном ширине экрана (контейнер с симметричными
 * полями и зазором 2*pad: scrollWidth = N * viewport с точностью до субпикселя).
 */
export function columnPageCount(scrollWidth: number, viewport: number): number {
  if (viewport <= 0 || scrollWidth <= viewport) return 1
  const ratio = scrollWidth / viewport
  const rounded = Math.round(ratio)
  // Дробные пиксели дают N*viewport ± epsilon — доверяем округлению с допуском.
  if (Math.abs(ratio - rounded) < 0.08) return Math.max(1, rounded)
  return Math.ceil(ratio)
}

/** Прогресс внутри главы по номеру страницы, 0..1. */
export function chapterProgress(page: number, total: number): number {
  if (total <= 1) return page <= 0 ? 0 : 1
  return Math.min(1, Math.max(0, page / (total - 1)))
}

/** Доля текста книги (по символам), прочитанная к началу главы. */
export function charsBeforeChapter(chapters: BookChapter[], chapter: number): number {
  return chapters
    .slice(0, Math.min(chapter, chapters.length))
    .reduce((sum, c) => sum + charsInChapter(c), 0)
}

export function charsInChapter(chapter: BookChapter): number {
  return chapter.paragraphs.reduce((sum, p) => sum + p.text.length + 1, 0)
}

export function totalChars(chapters: BookChapter[]): number {
  return chapters.reduce((sum, c) => sum + charsInChapter(c), 0)
}

/**
 * Общий прогресс 0..1: символы до текущей главы плюс доля текущей главы.
 * inside — длина текста, уже показанного в текущей главе (0..charsInChapter).
 */
export function bookProgress(chapters: BookChapter[], chapter: number, inside: number): number {
  const total = totalChars(chapters)
  if (total <= 0) return 0
  const before = charsBeforeChapter(chapters, chapter)
  const current = Math.min(Math.max(0, inside), charsInChapter(chapters[chapter] ?? { title: '', paragraphs: [] }))
  return Math.min(1, Math.max(0, (before + current) / total))
}
