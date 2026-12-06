import { describe, expect, it } from 'vitest'
import { pageCount, columnPageCount, pageOffset, chapterProgress, charsInChapter, charsBeforeChapter, bookProgress } from './paging'
import type { BookChapter } from './parse'

const P = (text: string) => ({ text, segments: [{ text }] })

describe('pageCount', () => {
  it('одна колонка шире вьюпорта = одна страница', () => {
    expect(pageCount(800, 800, 32)).toBe(1)
    expect(pageCount(400, 800, 32)).toBe(1)
  })

  it('считает страницы по колонкам с зазором', () => {
    // страница 800 + зазор 32 → шаг 832; текст 2464 = 800 + 2*832
    expect(pageCount(2464, 800, 32)).toBe(3)
  })

  it('округляет вверх для неполной последней страницы', () => {
    // 1601 = 800 + 801 → две полных + чуть-чуть → 3 страницы
    expect(pageCount(1601, 800, 0)).toBe(3)
  })
})

describe('columnPageCount', () => {
  it('целое число страниц при шаге = ширине экрана', () => {
    expect(columnPageCount(2400, 800)).toBe(3)
    expect(columnPageCount(800, 800)).toBe(1)
  })

  it('прощает субпиксельную погрешность scrollWidth', () => {
    expect(columnPageCount(2400.4, 800)).toBe(3)
    expect(columnPageCount(2399.7, 800)).toBe(3)
  })

  it('не доверяет сильно дробному соотношению', () => {
    expect(columnPageCount(2000, 800)).toBe(3)
  })
})

describe('pageOffset', () => {
  it('складывает ширину и зазор', () => {
    expect(pageOffset(800, 32)).toBe(832)
  })
})

describe('chapterProgress', () => {
  it('0 на первой странице, 1 на последней', () => {
    expect(chapterProgress(0, 5)).toBe(0)
    expect(chapterProgress(4, 5)).toBe(1)
    expect(chapterProgress(2, 5)).toBe(0.5)
  })

  it('главу из одной страницы не считает прочитанной заранее', () => {
    expect(chapterProgress(0, 1)).toBe(0)
    expect(chapterProgress(1, 1)).toBe(1)
  })
})

describe('bookProgress', () => {
  const chapters: BookChapter[] = [
    { title: '', paragraphs: [P('а'.repeat(300)), P('б'.repeat(300))] },
    { title: '', paragraphs: [P('в'.repeat(400))] },
    { title: '', paragraphs: [P('г'.repeat(200)), P('д'.repeat(200)), P('е'.repeat(200))] },
  ]

  it('0 в начале, 1 в конце книги', () => {
    expect(bookProgress(chapters, 0, 0)).toBe(0)
    expect(bookProgress(chapters, 2, charsInChapter(chapters[2]))).toBe(1)
  })

  it('учитывает символы до главы и внутри главы', () => {
    const before = charsBeforeChapter(chapters, 1)
    const total = 1606 // 602 + 401 + 603 (по +1 на абзац)
    expect(bookProgress(chapters, 1, charsInChapter(chapters[1]))).toBeCloseTo((before + 401) / total, 5)
    expect(bookProgress(chapters, 1, 0)).toBeCloseTo(before / total, 5)
  })
})
