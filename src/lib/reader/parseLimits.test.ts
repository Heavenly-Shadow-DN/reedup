import { describe, expect, it } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import { DEFAULT_PARSE_LIMITS, parseBookFile, parseEpub, resolveZipPath, type ParseLimits } from './parse'

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

const CONTAINER = `<?xml version="1.0" encoding="utf-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`

const OPF = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>Книга</dc:title><dc:creator>Автор</dc:creator>
  </metadata>
  <manifest><item id="c" href="ch.xhtml" media-type="application/xhtml+xml"/></manifest>
  <spine><itemref idref="c"/></spine>
</package>`

const CHAPTER = `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
  <head><title>Глава</title></head>
  <body>
    <h1>Глава</h1>
    <p>Текст<a epub:type="noteref" href="#n1">1</a> конец.</p>
    <aside epub:type="footnote" id="n1"><p>Пояснение</p></aside>
  </body>
</html>`

function buildEpub(extra: Record<string, Uint8Array> = {}): ArrayBuffer {
  return toArrayBuffer(
    zipSync({
      mimetype: strToU8('application/epub+zip'),
      'META-INF/container.xml': strToU8(CONTAINER),
      'OEBPS/content.opf': strToU8(OPF),
      'OEBPS/ch.xhtml': strToU8(CHAPTER),
      ...extra,
    }),
  )
}

const limits = (patch: Partial<ParseLimits>): ParseLimits => ({ ...DEFAULT_PARSE_LIMITS, ...patch })

describe('безопасность парсера', () => {
  it('не выпускает путь за корень архива', () => {
    expect(resolveZipPath('OEBPS/chapters', '../../secret.txt')).toBe('secret.txt')
    expect(resolveZipPath('', '/OEBPS/content.opf')).toBe('OEBPS/content.opf')
    expect(resolveZipPath('OEBPS', './images/../img.png')).toBe('OEBPS/img.png')
  })

  it('берёт сноску в примечание и не дублирует её в тексте главы', () => {
    const book = parseEpub(buildEpub())
    const texts = book.chapters[0].paragraphs.map((p) => p.text)
    expect(texts).toContain('Текст1 конец.')
    expect(texts.some((text) => text.includes('Пояснение'))).toBe(false)
    const note = book.chapters[0].paragraphs[0].segments.find((s) => s.note)
    expect(note?.note).toBe('Пояснение')
  })

  it('отказывается распаковывать архив больше лимита', () => {
    expect(() => parseEpub(buildEpub(), limits({ maxUnpackedBytes: 10 }))).toThrow('epub-too-large')
  })

  it('отказывается от подозрительного коэффициента сжатия', () => {
    const bomb = buildEpub({ 'OEBPS/big.bin': new Uint8Array(100_000) })
    expect(() => parseEpub(bomb, limits({ maxCompressionRatio: 2 }))).toThrow('epub-compression-ratio')
  })

  it('ограничивает размер одной записи', () => {
    expect(() => parseEpub(buildEpub(), limits({ maxEntryBytes: 20 }))).toThrow('epub-entry-too-large')
  })

  it('отклоняет файл больше общего лимита до чтения', async () => {
    const file = new File(['x'], 'big.txt', { type: 'text/plain' })
    Object.defineProperty(file, 'size', { value: DEFAULT_PARSE_LIMITS.maxFileBytes + 1 })
    await expect(parseBookFile(file)).rejects.toThrow('file-too-large')
  })
})
