// Генерирует тестовые книги: TXT, FB2 и настоящий EPUB (ZIP).
const { zipSync, strToU8 } = require('fflate')
const fs = require('fs')
const path = require('path')

const outDir = path.join(__dirname, 'books')
fs.mkdirSync(outDir, { recursive: true })

// --- TXT ---
const chapters = []
for (let c = 1; c <= 3; c++) {
  const lines = [`Глава ${c}. Проверка читалки.`]
  for (let p = 1; p <= 40; p++) {
    lines.push(`Глава ${c}, абзац ${p}. Это тестовый текст, разбитый на абзацы, чтобы проверить листание, прогресс и восстановление позиции. Каждая строка заканчивается точкой.`)
  }
  chapters.push(lines.join('\n\n'))
}
fs.writeFileSync(path.join(outDir, 'test-book.txt'), chapters.join('\n\n'), 'utf8')

// --- FB2 ---
const fb2 = `<?xml version="1.0" encoding="utf-8"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0">
  <description><title-info>
    <book-title>FB2 Тест</book-title>
    <author><first-name>Анна</first-name><last-name>Тестова</last-name></author>
  </title-info></description>
  <body>
    ${[1, 2].map((c) => `<section><title><p>Часть ${c}</p></title>${Array.from({ length: 10 }, (_, i) => `<p>Абзац ${i + 1} из части ${c}. Проверка парсера FB2.</p>`).join('')}</section>`).join('\n')}
  </body>
</FictionBook>`
fs.writeFileSync(path.join(outDir, 'test-book.fb2'), fb2, 'utf8')

// --- FB2 с форматированием (жирный, курсив, индексы) ---
const fb2Styled = `<?xml version="1.0" encoding="utf-8"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.gribuser.ru/xml/fictionbook/2.0/link">
  <description><title-info>
    <book-title>FB2 Форматирование</book-title>
    <author><first-name>Марк</first-name><last-name>Разметкин</last-name></author>
  </title-info></description>
  <body>
    ${[1, 2].map((c) => `<section><title><p>Часть ${c}</p></title>${Array.from({ length: 12 }, (_, i) => `<p>Абзац ${i + 1} части ${c}: <strong>жирный текст</strong>, <em>курсив</em> и <strong>жирный с <em>курсивом внутри</em></strong>. Формула H<sub>2</sub>O и сноска<a l:href="#note_${i + 1}"><sup>${i + 1}</sup></a>.</p>`).join('')}</section>`).join('\n')}
  </body>
  <body name="notes">
    ${Array.from({ length: 12 }, (_, i) => `<section id="note_${i + 1}"><title><p>${i + 1}</p></title><p>Пояснение к сноске ${i + 1}: так устроен тест сносок.</p></section>`).join('')}
  </body>
</FictionBook>`
fs.writeFileSync(path.join(outDir, 'test-formatted.fb2'), fb2Styled, 'utf8')

// --- EPUB ---
const page = (title, body) => `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>${title}</title></head>
<body><h1>${title}</h1>${body}</body></html>`

const chapterFiles = [1, 2, 3].map((c) => ({
  name: `chap${c}.xhtml`,
  title: `Эпаб Глава ${c}`,
  html: page(
    `Эпаб Глава ${c}`,
    Array.from({ length: 8 }, (_, i) => `<p>Эпаб глава ${c}, абзац ${i + 1}. Проверка парсера EPUB: спайн, манифест, главы.</p>`).join('') +
      (c === 2 ? `<img src="images/pic1.png" alt="Тестовая картинка"/>` : ''),
  ),
}))

// Крошечный PNG 1×1
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

const epub = {
  'mimetype': strToU8('application/epub+zip'),
  'META-INF/container.xml': strToU8(`<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`),
  'OEBPS/content.opf': strToU8(`<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>EPUB Тест</dc:title><dc:creator>Пётр Тестов</dc:creator><dc:language>ru</dc:language>
    <identifier id="id">test-epub-id</identifier>
  </metadata>
  <manifest>
    <item id="pic1" href="images/pic1.png" media-type="image/png"/>
    ${chapterFiles.map((f) => `<item id="${f.name.replace('.xhtml', '')}" href="${f.name}" media-type="application/xhtml+xml"/>`).join('\n    ')}
  </manifest>
  <spine>${chapterFiles.map((f) => `<itemref idref="${f.name.replace('.xhtml', '')}"/>`).join('')}</spine>
</package>`),
  ...Object.fromEntries(chapterFiles.map((f) => [`OEBPS/${f.name}`, strToU8(f.html)])),
  'OEBPS/images/pic1.png': png,
}
fs.writeFileSync(path.join(outDir, 'test-book.epub'), Buffer.from(zipSync(epub)))

console.log('Created:', fs.readdirSync(outDir))
