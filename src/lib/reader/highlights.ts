import type { BookParagraph } from './parse'

/** Доступные цвета выделения. */
export const HIGHLIGHT_COLORS = ['yellow', 'green', 'blue', 'pink', 'gray'] as const
export type HighlightColor = (typeof HIGHLIGHT_COLORS)[number]

export interface Highlight {
  id: string
  chapter: number
  /** Индекс абзаца внутри главы (учитывая вставленный заголовок главы — он не индексируется). */
  paragraph: number
  /** Границы по символьному индексу в paragraph.text. */
  start: number
  end: number
  color: HighlightColor
  text: string
  createdAt: number
}

/** Закрашенный кусок: текст + цвет + форматирование сегмента (+ сноска). */
export interface TextRun {
  text: string
  color?: HighlightColor
  bold?: boolean
  italic?: boolean
  sub?: boolean
  sup?: boolean
  strike?: boolean
  note?: string
}

/**
 * Разбивает сегменты абзаца на куски по границам выделений.
 * Цвет считается по символам: перекрывающиеся выделения — побеждает добавленное
 * позднее. Каждый кусок наследует форматирование своего сегмента.
 */
export function splitIntoRuns(
  paragraph: BookParagraph,
  highlights: Highlight[] = [],
): TextRun[] {
  const len = paragraph.text.length
  // Цвет каждого символа (undefined = без выделения).
  const colors: Array<HighlightColor | undefined> = new Array(len).fill(undefined)
  for (const h of highlights) {
    const start = Math.max(0, h.start)
    const end = Math.min(len, h.end)
    for (let i = start; i < end; i++) colors[i] = h.color
  }

  const runs: TextRun[] = []
  const push = (run: TextRun): void => {
    if (!run.text) return
    const prev = runs[runs.length - 1]
    // Одинаковые формат + цвет схлопываем (в том числе между сегментами).
    if (sameFormat(prev, run) && prev.color === run.color) {
      prev.text += run.text
      return
    }
    runs.push(run)
  }

  let pos = 0
  for (const segment of paragraph.segments) {
    const segStart = pos
    const segEnd = pos + segment.text.length
    pos = segEnd
    let cursor = segStart
    while (cursor < segEnd) {
      const color = colors[cursor]
      let runEnd = cursor + 1
      while (runEnd < segEnd && colors[runEnd] === color) runEnd++
      push({
        text: paragraph.text.slice(cursor, runEnd),
        color: color || undefined,
        bold: segment.bold || undefined,
        italic: segment.italic || undefined,
        sub: segment.sub || undefined,
        sup: segment.sup || undefined,
        strike: segment.strike || undefined,
        note: segment.note || undefined,
      })
      cursor = runEnd
    }
  }
  return runs
}

function sameFormat(a: TextRun | undefined, b: TextRun): boolean {
  if (!a) return false
  return !!(
    (a.bold ?? false) === (b.bold ?? false) &&
    (a.italic ?? false) === (b.italic ?? false) &&
    (a.sub ?? false) === (b.sub ?? false) &&
    (a.sup ?? false) === (b.sup ?? false) &&
    (a.strike ?? false) === (b.strike ?? false) &&
    a.note === b.note
  )
}

/** Создание выделения из символьных границ. */
export function makeHighlight(
  chapter: number,
  paragraph: number,
  start: number,
  end: number,
  color: HighlightColor,
  text: string,
): Highlight {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    chapter,
    paragraph,
    start,
    end,
    color,
    text,
    createdAt: Date.now(),
  }
}
