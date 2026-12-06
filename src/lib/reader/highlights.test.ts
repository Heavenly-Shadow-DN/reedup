import { describe, expect, it } from 'vitest'
import { splitIntoRuns, makeHighlight } from './highlights'
import type { BookParagraph } from './parse'

const para = (segments: BookParagraph['segments']): BookParagraph => ({
  text: segments.map((s) => s.text).join(''),
  segments,
})

describe('splitIntoRuns', () => {
  it('без выделений возвращает один кусок на сегмент', () => {
    const p = para([{ text: 'Раз' }, { text: 'Два', bold: true }])
    const runs = splitIntoRuns(p)
    expect(runs).toEqual([{ text: 'Раз' }, { text: 'Два', bold: true }])
  })

  it('выделение посреди текста даёт три куска с цветом', () => {
    const p = para([{ text: 'абвгдеж' }])
    const hl = makeHighlight(0, 0, 2, 5, 'yellow', 'вгд')
    const runs = splitIntoRuns(p, [hl])
    expect(runs).toEqual([
      { text: 'аб' },
      { text: 'вгд', color: 'yellow' },
      { text: 'еж' },
    ])
  })

  it('сохраняет форматирование внутри выделенного куска', () => {
    const p = para([{ text: 'тёплый ' }, { text: 'пушистый', bold: true }, { text: ' кот' }])
    const hl = makeHighlight(0, 0, 4, 14, 'green', 'лый пушистый')
    const runs = splitIntoRuns(p, [hl])
    expect(runs).toEqual([
      { text: 'тёпл' },
      { text: 'ый ', color: 'green' },
      { text: 'пушисты', bold: true, color: 'green' },
      { text: 'й', bold: true },
      { text: ' кот' },
    ])
  })

  it('позднее выделение перекрывает раннее', () => {
    const p = para([{ text: 'абвгде' }])
    const h1 = makeHighlight(0, 0, 0, 4, 'yellow', 'абвг')
    const h2 = makeHighlight(0, 0, 2, 6, 'pink', 'вгде')
    const runs = splitIntoRuns(p, [h1, h2])
    expect(runs).toEqual([
      { text: 'аб', color: 'yellow' },
      { text: 'вгде', color: 'pink' },
    ])
  })

  it('несколько сегментов внутри одного выделения схлопываются по цвету', () => {
    const p = para([{ text: 'первый ' }, { text: 'второй' }])
    const hl = makeHighlight(0, 0, 3, 13, 'blue', 'вый второй')
    const runs = splitIntoRuns(p, [hl])
    expect(runs).toEqual([
      { text: 'пер' },
      { text: 'вый второй', color: 'blue' },
    ])
  })

  it('сегмент со сноской проходит в runs с полем note', () => {
    const p = para([{ text: 'Текст' }, { text: '1', sup: true, note: 'Пояснение' }, { text: ' конец' }])
    const runs = splitIntoRuns(p)
    expect(runs).toEqual([
      { text: 'Текст' },
      { text: '1', sup: true, note: 'Пояснение' },
      { text: ' конец' },
    ])
  })
})

describe('makeHighlight', () => {
  it('заполняет границы и текст', () => {
    const hl = makeHighlight(1, 2, 5, 9, 'pink', 'текст')
    expect(hl.chapter).toBe(1)
    expect(hl.paragraph).toBe(2)
    expect(hl.start).toBe(5)
    expect(hl.end).toBe(9)
    expect(hl.color).toBe('pink')
    expect(hl.text).toBe('текст')
    expect(hl.id).toBeTruthy()
  })
})
