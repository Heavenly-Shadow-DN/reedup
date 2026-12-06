// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { zipSync, strToU8 } from 'fflate'
import { parseBookFile, parseEpub, splitParagraphs, detectFormat, parseFb2, normalizeDashes } from './parse'

describe('splitParagraphs', () => {
  it('режет текст по переносам и убирает пустые строки', () => {
    const text = 'Первая строка\n\nВторая строка\r\n\r\n  Третья  \n'
    expect(splitParagraphs(text)).toEqual([
      'Первая строка',
      'Вторая строка',
      'Третья',
    ])
  })

  it('возвращает пустой массив для пустого текста', () => {
    expect(splitParagraphs('   \n \n')).toEqual([])
  })
})

describe('normalizeDashes', () => {
  it('превращает два дефиса в среднее тире, три — в длинное', () => {
    expect(normalizeDashes('Он сказал -- это важно')).toBe('Он сказал \u2013 это важно')
    expect(normalizeDashes('Мне отмщение --- так')).toBe('Мне отмщение \u2014 так')
  })

  it('не трогает одиночный дефис в словах и числах', () => {
    expect(normalizeDashes('кто-то по-русски 2-3 дня')).toBe('кто-то по-русски 2-3 дня')
  })

  it('оставляет настоящие тире как есть', () => {
    expect(normalizeDashes('уже — тире – и ещё')).toBe('уже — тире – и ещё')
  })
})

describe('detectFormat', () => {
  it('определяет формат по расширению, без учёта регистра', () => {
    expect(detectFormat('book.EPUB')).toBe('epub')
    expect(detectFormat('book.fb2')).toBe('fb2')
    expect(detectFormat('notes.txt')).toBe('txt')
    expect(detectFormat('test.md')).toBe('txt')
  })

  it('бросает ошибку для неизвестного формата', () => {
    expect(() => detectFormat('book.mobi')).toThrow(/unsupported-format/)
  })
})

describe('parseFb2', () => {
  const fb2 = `
<FictionBook>
  <description><title-info>
    <book-title>Тестовая книга</book-title>
    <author><first-name>Иван</first-name><last-name>Иванов</last-name></author>
  </title-info></description>
  <body>
    <section>
      <title><p>Глава 1</p></title>
      <p>Первый абзац.</p>
      <p>Второй абзац.</p>
    </section>
    <section>
      <title><p>Глава 2</p></title>
      <p>Третий абзац.</p>
    </section>
  </body>
</FictionBook>`

  it('достаёт название, автора и главы с заголовками', () => {
    const book = parseFb2(fb2)
    expect(book.title).toBe('Тестовая книга')
    expect(book.author).toBe('Иван Иванов')
    expect(book.chapters).toHaveLength(2)
    expect(book.chapters[0].title).toBe('Глава 1')
    expect(book.chapters[0].paragraphs.map((p) => p.text)).toEqual(['Первый абзац.', 'Второй абзац.'])
    expect(book.chapters[1].title).toBe('Глава 2')
  })

  it('режет тело без секций на абзацы', () => {
    const simple = `<FictionBook><body><p>Один</p><p>Два</p></body></FictionBook>`
    const book = parseFb2(simple)
    expect(book.chapters).toHaveLength(1)
    expect(book.chapters[0].paragraphs.map((p) => p.text)).toEqual(['Один', 'Два'])
  })

  it('сохраняет жирность, курсив и вложенное форматирование', () => {
    const styled = `<FictionBook><body>
      <p>Обычный <strong>жирный</strong> и <em>курсив</em> текст.</p>
      <p><b>Жирный <i>и курсив внутри</i></b> конец.</p>
      <p>Формула H<sub>2</sub>O и сноска<sup>1</sup>.</p>
    </body></FictionBook>`
    const book = parseFb2(styled)
    const [p1, p2, p3] = book.chapters[0].paragraphs
    expect(p1.text).toBe('Обычный жирный и курсив текст.')
    expect(p1.segments).toEqual([
      { text: 'Обычный ' },
      { text: 'жирный', bold: true },
      { text: ' и ' },
      { text: 'курсив', italic: true },
      { text: ' текст.' },
    ])
    // Вложенность накапливается
    // «конец.» уже за пределами <b> — без жирности
    expect(p2.segments).toEqual([
      { text: 'Жирный ', bold: true },
      { text: 'и курсив внутри', bold: true, italic: true },
      { text: ' конец.' },
    ])
    expect(p3.segments.some((s) => s.sub)).toBe(true)
    expect(p3.segments.some((s) => s.sup)).toBe(true)
  })

  it('превращает дефисы Lib.ru в тире и не портит дефисные слова', () => {
    const dashed = `<FictionBook><body><section>
      <title><p>Глава -- первая</p></title>
      <p>Он сказал -- хорошо, а потом --- плохо.</p>
      <p>Кто-то по-русски ушёл 2-3 дня назад.</p>
    </section></body></FictionBook>`
    const book = parseFb2(dashed)
    expect(book.chapters[0].title).toBe('Глава \u2013 первая')
    expect(book.chapters[0].paragraphs.map((p) => p.text)).toEqual([
      'Он сказал \u2013 хорошо, а потом \u2014 плохо.',
      'Кто-то по-русски ушёл 2-3 дня назад.',
    ])
  })

  it('восстанавливает FB2 с забытым закрывающим тегом', () => {
    const broken = `<FictionBook><body>
      <section><p>Текст до сбоя.</p><title><p>Глава</p></section>
      <section><title><p>Вторая</p></title><p>Текст после сбоя.</p></section>
    </body></FictionBook>`
    const book = parseFb2(broken)
    expect(book.chapters[0].title).toBe('Глава')
    expect(book.chapters[0].paragraphs.map((p) => p.text)).toContain('Текст до сбоя.')
    expect(book.chapters[1].paragraphs.map((p) => p.text)).toContain('Текст после сбоя.')
  })

  it('вставляет картинки из binary как data URI', () => {
    const withImage = `<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.gribuser.ru/xml/fictionbook/2.0/link"><body>
      <p>До картинки.</p>
      <image l:href="#pic1.png"/>
      <p>После.</p>
    </body>
    <binary id="pic1.png" content-type="image/png">gAABAA==</binary>
    </FictionBook>`
    const book = parseFb2(withImage)
    const [p1, img, p2] = book.chapters[0].paragraphs
    expect(p1.text).toBe('До картинки.')
    // В браузере картинка идёт через Blob-URL, в средах без createObjectURL — data URI.
    expect(img.image?.startsWith('blob:') || img.image === 'data:image/png;base64,gAABAA==').toBe(true)
    expect(img.text).toBe('')
    expect(p2.text).toBe('После.')
  })

  it('разрешает сноски: тело notes не глава, ссылка становится sup с текстом пояснения', () => {
    const withNotes = `<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.gribuser.ru/xml/fictionbook/2.0/link">
      <body>
        <section><title><p>Глава</p></title>
          <p>Текст со сноской<a l:href="#n1"><sup>1</sup></a> в конце.</p>
        </section>
      </body>
      <body name="notes">
        <section id="n1"><title><p>1</p></title><p>Пояснение к первой сноске.</p></section>
        <section id="n2"><title><p>2</p></title><p>Пояснение ко второй.</p></section>
      </body>
    </FictionBook>`
    const book = parseFb2(withNotes)
    // Только одна глава — notes не попали в содержание
    expect(book.chapters).toHaveLength(1)
    expect(book.chapters[0].title).toBe('Глава')
    const seg = book.chapters[0].paragraphs[0].segments.find((s) => s.note)
    expect(seg).toMatchObject({ text: '1', sup: true, note: 'Пояснение к первой сноске.' })
  })
})

function packZip(files: Record<string, string>): ArrayBuffer {
  const zipped = zipSync(
    Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)])),
  )
  return zipped.buffer.slice(zipped.byteOffset, zipped.byteOffset + zipped.byteLength) as ArrayBuffer
}

type EpubPage = { id: string; href: string; html: string }

function makeEpub(options: {
  title?: string
  pages: EpubPage[]
  /** Содержимое <ol> в nav.xhtml. */
  navList?: string
  ncx?: string
}): ArrayBuffer {
  const title = options.title ?? 'Тестовая книга'
  const manifest = options.pages
    .map(
      (page) =>
        `<item id="${page.id}" href="${page.href}" media-type="application/xhtml+xml"/>`,
    )
    .join('')
  const spine = options.pages.map((page) => `<itemref idref="${page.id}"/>`).join('')
  const navItem = options.navList
    ? '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>'
    : ''
  const ncxItem = options.ncx
    ? '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>'
    : ''

  const opf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">test</dc:identifier>
    <dc:title>${title}</dc:title>
    <dc:creator>Тестовый автор</dc:creator>
  </metadata>
  <manifest>${navItem}${ncxItem}${manifest}</manifest>
  <spine${options.ncx ? ' toc="ncx"' : ''}>${spine}</spine>
</package>`

  const files: Record<string, string> = {
    'META-INF/container.xml': `<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`,
    'OEBPS/content.opf': opf,
  }

  for (const page of options.pages) {
    files[`OEBPS/${page.href}`] = `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>${title}</title></head><body>${page.html}</body></html>`
  }

  if (options.navList) {
    files['OEBPS/nav.xhtml'] = `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
<body><nav epub:type="toc"><ol>${options.navList}</ol></nav></body></html>`
  }
  if (options.ncx) files['OEBPS/toc.ncx'] = options.ncx

  return packZip(files)
}

describe('parseEpub: оглавление и главы', () => {
  it('строит главы по TOC и склеивает продолжение главы из соседнего файла', () => {
    const buffer = makeEpub({
      pages: [
        { id: 'ch1', href: 'ch1.xhtml', html: '<h1>Глава первая</h1><p>Текст один.</p>' },
        { id: 'ch1b', href: 'ch1b.xhtml', html: '<p>Продолжение первой главы.</p>' },
        { id: 'ch2', href: 'ch2.xhtml', html: '<h1>Глава вторая</h1><p>Текст два.</p>' },
      ],
      navList:
        '<li><a href="ch1.xhtml">Глава первая</a></li>' +
        '<li><a href="ch2.xhtml">Глава вторая</a></li>',
    })

    const book = parseEpub(buffer)
    expect(book.title).toBe('Тестовая книга')
    // Три файла spine, но две главы: продолжение не стало отдельной главой.
    expect(book.chapters).toHaveLength(2)
    expect(book.chapters[0].title).toBe('Глава первая')
    expect(book.chapters[0].paragraphs.map((p) => p.text)).toEqual([
      'Текст один.',
      'Продолжение первой главы.',
    ])
    expect(book.chapters[1].title).toBe('Глава вторая')
  })

  it('делит один XHTML на главы по якорям TOC', () => {
    const buffer = makeEpub({
      pages: [
        {
          id: 'all',
          href: 'book.xhtml',
          html:
            '<h1>Книга</h1>' +
            '<h2 id="c1">Глава 1</h2><p>Первый.</p>' +
            '<h2 id="c2">Глава 2</h2><p>Второй.</p>',
        },
      ],
      navList:
        '<li><a href="book.xhtml#c1">Глава 1</a></li>' +
        '<li><a href="book.xhtml#c2">Глава 2</a></li>',
    })

    const book = parseEpub(buffer)
    expect(book.chapters).toHaveLength(2)
    expect(book.chapters[0]).toMatchObject({ title: 'Глава 1' })
    expect(book.chapters[0].paragraphs.map((p) => p.text)).toEqual(['Первый.'])
    expect(book.chapters[1].paragraphs.map((p) => p.text)).toEqual(['Второй.'])
  })

  it('без TOC делит по заголовкам одного уровня, а не по каждому файлу spine', () => {
    const buffer = makeEpub({
      pages: [
        { id: 'ch1', href: 'ch1.xhtml', html: '<h1>Глава первая</h1><p>Раз.</p>' },
        { id: 'ch1b', href: 'ch1b.xhtml', html: '<p>Два.</p>' },
        { id: 'ch2', href: 'ch2.xhtml', html: '<h1>Глава вторая</h1><p>Три.</p>' },
      ],
    })

    const book = parseEpub(buffer)
    expect(book.chapters).toHaveLength(2)
    expect(book.chapters[0].title).toBe('Глава первая')
    expect(book.chapters[0].paragraphs.map((p) => p.text)).toEqual(['Раз.', 'Два.'])
    expect(book.chapters[1].title).toBe('Глава вторая')
  })

  it('читает EPUB2 NCX и не делает главами служебные пункты', () => {
    const ncx = `<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <navMap>
    <navPoint id="n0"><navLabel><text>Cover</text></navLabel><content src="cover.xhtml"/></navPoint>
    <navPoint id="n1"><navLabel><text>Глава первая</text></navLabel><content src="ch1.xhtml"/></navPoint>
    <navPoint id="n2"><navLabel><text>Глава вторая</text></navLabel><content src="ch2.xhtml"/></navPoint>
  </navMap>
</ncx>`
    const buffer = makeEpub({
      pages: [
        { id: 'cover', href: 'cover.xhtml', html: '<h1>Cover</h1><p>Обложка.</p>' },
        { id: 'ch1', href: 'ch1.xhtml', html: '<h1>Глава первая</h1><p>Раз.</p>' },
        { id: 'ch2', href: 'ch2.xhtml', html: '<h1>Глава вторая</h1><p>Два.</p>' },
      ],
      ncx,
    })

    const book = parseEpub(buffer)
    // Cover отфильтрован как служебный пункт; страница попала во фронтматтер.
    const titles = book.chapters.map((chapter) => chapter.title)
    expect(titles).not.toContain('Cover')
    expect(titles).toEqual(expect.arrayContaining(['Глава первая', 'Глава вторая']))
    const first = book.chapters.find((chapter) => chapter.title === 'Глава первая')
    expect(first?.paragraphs.map((p) => p.text)).toEqual(['Раз.'])
  })
})

describe('parseBookFile: TXT', () => {
  function txtFile(content: string, name = 'book.txt'): File {
    return new File([content], name, { type: 'text/plain' })
  }

  it('снимает обёртку Gutenberg, берёт название и автора из заголовка', async () => {
    const content = `The Project Gutenberg eBook of Test Book

Title: Настоящее название
Author: Иван Автор

*** START OF THE PROJECT GUTENBERG EBOOK TEST BOOK ***

CHAPTER I. Начало

Первый абзац книги.

CHAPTER II. Продолжение

Второй абзац книги.

*** END OF THE PROJECT GUTENBERG EBOOK TEST BOOK ***
Лицензия, которую не нужно читать.
`
    const book = await parseBookFile(txtFile(content))
    expect(book.title).toBe('Настоящее название')
    expect(book.author).toBe('Иван Автор')
    expect(book.chapters.map((chapter) => chapter.title)).toEqual([
      'CHAPTER I. Начало',
      'CHAPTER II. Продолжение',
    ])
    expect(book.chapters[0].paragraphs.map((p) => p.text)).toEqual(['Первый абзац книги.'])
    expect(book.chapters[1].paragraphs.map((p) => p.text)).toEqual(['Второй абзац книги.'])
  })

  it('не считает обычное предложение с «Part» заголовком', async () => {
    const book = await parseBookFile(
      txtFile('Part of the problem is attention.\n\nВторой абзац.\n'),
    )
    expect(book.chapters).toHaveLength(1)
    expect(book.chapters[0].title).toBe('')
    expect(book.chapters[0].paragraphs[0].text).toBe('Part of the problem is attention.')
  })

  it('превращает дефисы Lib.ru в тире в плоском TXT', async () => {
    const book = await parseBookFile(
      txtFile('Он ответил -- коротко.\n\nПотом добавил --- с улыбкой.\n'),
    )
    expect(book.chapters[0].paragraphs.map((p) => p.text)).toEqual([
      'Он ответил \u2013 коротко.',
      'Потом добавил \u2014 с улыбкой.',
    ])
  })
})
