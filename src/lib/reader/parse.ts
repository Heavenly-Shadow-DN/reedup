import { unzipSync, strFromU8 } from 'fflate'

export interface ParseLimits {
  maxFileBytes: number
  maxUnpackedBytes: number
  maxEntryBytes: number
  maxCompressionRatio: number
}

/** Защита от «zip-бомб» и случайно огромных файлов. */
export const DEFAULT_PARSE_LIMITS: ParseLimits = {
  // Большие иллюстрированные книги (манга, комиксы) бывают 150–250 МБ.
  maxFileBytes: 300 * 1024 * 1024,
  maxUnpackedBytes: 600 * 1024 * 1024,
  maxEntryBytes: 128 * 1024 * 1024,
  maxCompressionRatio: 200,
}

/** Кусок абзаца с одним форматированием (жирный, курсив и т. д.). */
export interface ParagraphSegment {
  text: string
  bold?: boolean
  italic?: boolean
  sub?: boolean
  sup?: boolean
  strike?: boolean
  /** Сноска: текст пояснения (показывается в шторке снизу по тапу). */
  note?: string
}

/** Абзац: тип блока (обычный текст, заголовок, цитата) + сегменты. */
export interface BookParagraph {
  text: string
  /** Заголовок внутри главы: уровень 1..3. */
  heading?: 1 | 2 | 3
  blockquote?: boolean
  segments: ParagraphSegment[]
  /** Картинка блока — data URI (из EPUB/FB2). */
  image?: string
  alt?: string
}

export interface BookChapter {
  title: string
  /** Абзацы главы — блоки с форматированием. */
  paragraphs: BookParagraph[]
}

const EN_DASH = '\u2013'
const EM_DASH = '\u2014'

/**
 * Тексты Lib.ru (az.lib.ru) набирали тире дефисами: `--` вместо среднего и
 * `---` вместо длинного. Приводим их к типографским знакам, не трогая
 * одиночный дефис внутри слов («кто-то», «по-русски»).
 */
export function normalizeDashes(text: string): string {
  if (!text.includes('--')) return text
  return text.replace(/-{2,}/g, (run) => {
    if (run.length === 2) return EN_DASH
    if (run.length === 3) return EM_DASH
    // Длинные цепочки дефисов — разделитель в исходнике: оставляем одно тире.
    return EM_DASH
  })
}

/** Абзац без форматирования (плоский текст). */
export function plainParagraph(text: string): BookParagraph {
  const normalized = normalizeDashes(text)
  return { text: normalized, segments: [{ text: normalized }] }
}

/**
 * Строит сегменты абзаца из DOM-узлов, учитывая инлайновую разметку
 * (strong/b, em/i, sub, sup, s/strike) — вложенность накапливается.
 */
export function segmentsFromNodes(
  nodes: Iterable<Node>,
  inherited: ParagraphSegment = { text: '' },
  notes?: Map<string, string>,
): ParagraphSegment[] {
  const out: ParagraphSegment[] = []
  for (const node of nodes) {
    if (node.nodeType === Node.TEXT_NODE) {
      const raw = node.textContent ?? ''
      if (!raw.trim()) {
        // Пробел только между двумя тегами может быть значимым («<b>а</b> <i>б</i>»);
        // отступы после перевода строки внутри абзаца — нет.
        const betweenElements =
          node.previousSibling?.nodeType === Node.ELEMENT_NODE &&
          node.nextSibling?.nodeType === Node.ELEMENT_NODE
        if (betweenElements) out.push({ ...inherited, text: ' ' })
        continue
      }
      const text = normalizeDashes(raw.replace(/[ \t\r\n]+/g, ' '))
      // Схлопываем подряд идущие сегменты с одинаковым форматированием.
      const prev = out[out.length - 1]
      const flags = (s: ParagraphSegment) => `${s.bold ? 1 : 0}${s.italic ? 1 : 0}${s.sub ? 1 : 0}${s.sup ? 1 : 0}${s.strike ? 1 : 0}${s.note ? 1 : 0}`
      if (prev && flags(prev) === flags(inherited)) prev.text += text
      else out.push({ ...inherited, text })
      continue
    }
    if (node.nodeType !== Node.ELEMENT_NODE) continue
    const el = node as Element
    const tag = el.tagName.toLowerCase()
    // Сноска: ссылка, ведущая на известный текст примечания (EPUB noteref, FB2 notes).
    if (tag === 'a' && notes) {
      const href = el.getAttribute('href') ?? el.getAttribute('l:href') ?? el.getAttributeNS('http://www.w3.org/1999/xlink', 'href') ?? ''
      const targetId = href.includes('#') ? href.split('#')[1] : ''
      const note = targetId ? notes.get(targetId) : undefined
      if (note) {
        const refText = (el.textContent ?? '').trim() || '*'
        out.push({ ...inherited, text: refText, sup: true, note })
        continue
      }
    }
    let style = inherited
    if (tag === 'strong' || tag === 'b') style = { ...inherited, bold: true }
    else if (tag === 'em' || tag === 'i' || tag === 'emphasis' || tag === 'cite') style = { ...inherited, italic: true }
    else if (tag === 'sub') style = { ...inherited, sub: true }
    else if (tag === 'sup') style = { ...inherited, sup: true }
    else if (tag === 's' || tag === 'strike' || tag === 'strikethrough') style = { ...inherited, strike: true }
    out.push(...segmentsFromNodes(el.childNodes, style, notes))
  }
  return out
}

export interface ParsedBook {
  title: string
  author: string
  chapters: BookChapter[]
}

const TEXT_EXTENSIONS = new Set(['txt', 'md', 'log'])
const UTF_BOM_PATTERNS: Array<[number[], string]> = [
  [[0xef, 0xbb, 0xbf], 'utf-8'],
  [[0xff, 0xfe], 'utf-16le'],
  [[0xfe, 0xff], 'utf-16be'],
]

function decodeText(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  const fallback = 'windows-1251'
  for (const [signature, encoding] of UTF_BOM_PATTERNS) {
    if (bytes.length >= signature.length && signature.every((b, i) => bytes[i] === b)) {
      return new TextDecoder(encoding).decode(bytes.subarray(signature.length))
    }
  }
  // Не-UTF-8 русские тексты чаще всего в windows-1251: если декодер даёт
  // выключенный (replacement) символ, считаем это основанием сменить кодировку."""
  const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(bytes)
  if (!utf8.includes('\uFFFD')) return utf8
  try {
    return new TextDecoder(fallback).decode(bytes)
  } catch {
    return utf8
  }
}

/** Режем текст на абзацы: пустая строка или перенос строки = конец абзаца. */
export function splitParagraphs(text: string): string[] {
  return text
    .split(/\r\n|\n|\r/g)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
}

function detectTitle(content: string, filename: string): string {
  const firstLine = splitParagraphs(content)[0]
  if (firstLine && firstLine.length <= 120) return normalizeDashes(firstLine)
  return filename
}

/**
 * Project Gutenberg оборачивает текст служебным заголовком и лицензией.
 * Без обрезки первая «глава» — это адрес сайта и правила использования.
 */
function stripGutenbergWrapper(content: string): { text: string; title: string; author: string } {
  const lines = content.split(/\r\n|\n|\r/g)
  const startIndex = lines.findIndex((line) =>
    /\*\*\*\s*START OF (THE|THIS) PROJECT GUTENBERG EBOOK/i.test(line),
  )
  const endIndex = lines.findIndex((line) =>
    /\*\*\*\s*END OF (THE|THIS) PROJECT GUTENBERG EBOOK/i.test(line),
  )

  let title = ''
  let author = ''
  const headerEnd = startIndex >= 0 ? startIndex : Math.min(lines.length, 120)
  for (let i = 0; i < headerEnd; i++) {
    const titleMatch = lines[i].match(/^\s*Title:\s*(.+?)\s*$/i)
    if (titleMatch) title = titleMatch[1]
    const authorMatch = lines[i].match(/^\s*Author:\s*(.+?)\s*$/i)
    if (authorMatch) author = authorMatch[1]
  }

  if (startIndex >= 0) {
    const markerTitle = lines[startIndex].match(/EBOOK\s+(.+?)\s*\*\*\*/i)
    if (markerTitle) title = title || markerTitle[1].trim()
  }

  const from = startIndex >= 0 ? startIndex + 1 : 0
  const to = endIndex > from ? endIndex : lines.length
  return { text: lines.slice(from, to).join('\n'), title, author }
}

/**
 * Заголовок главы в обычном тексте. Требуем номер/слово после «главы» или
 * «части», чтобы строка «Part of the problem…» не стала главой.
 */
const TXT_HEADING =
  /^\s*(?:(?:chapter|part|book|volume|section|глава|часть|книга|том|раздел)\s+(?:the\s+)?(?:[ivxlcdm]+|\d+(?:[.:]\d+)*|one|two|three|four|five|six|seven|eight|nine|ten|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|[а-яё]+)\b.{0,100}|(?:пролог|эпилог|введение|заключение|предисловие|послесловие|эпиграф)\b.{0,100})\s*$/i

function isTxtHeading(line: string): boolean {
  const trimmed = line.trim()
  if (!trimmed || trimmed.length > 140) return false
  return TXT_HEADING.test(trimmed)
}

/** Делит плоский текст на главы по строкам-заголовкам. */
function splitTextIntoChapters(text: string): BookChapter[] {
  const paragraphs = splitParagraphs(text)
  if (paragraphs.length === 0) return []

  const chapters: BookChapter[] = []
  let current: BookParagraph[] = []
  let title = ''

  const flush = () => {
    if (current.length === 0) return
    chapters.push({ title, paragraphs: current })
    current = []
  }

  for (const line of paragraphs) {
    if (isTxtHeading(line)) {
      flush()
      title = normalizeDashes(line.replace(/\s+/g, ' ').trim())
      continue
    }
    current.push(plainParagraph(line))
  }
  flush()

  if (chapters.length === 0) return [{ title: '', paragraphs: paragraphs.map(plainParagraph) }]
  return chapters
}

/** Путь внутри архива: '..' не выходит за корень ZIP. */
export function resolveZipPath(base: string, path: string): string {
  const parts: string[] = []
  for (const segment of [base, path].filter(Boolean).join('/').split('/')) {
    if (!segment || segment === '.') continue
    if (segment === '..') {
      parts.pop()
      continue
    }
    parts.push(segment)
  }
  return parts.join('/')
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/** Пустые элементы FB2, которые не требуют закрывающего тега. */
const FB2_VOID_TAGS = new Set(['empty-line', 'image'])

/**
 * az.lib.ru иногда отдаёт FB2 с лишними или незакрытыми тегами
 * (`</section>` до `</title>`, двойной `</title>`). Строгий XML-парсер на
 * таком файле падает целиком, поэтому чиним разметку: выбрасываем закрывающие
 * теги без пары, непарные открытые закрываем в конце и экранируем «голые» &.
 */
export function repairFb2Xml(xml: string): string {
  const source = xml.replace(/&(?!(?:[a-zA-Z][\w.-]*|#\d+|#x[0-9a-fA-F]+);)/g, '&amp;')
  const out: string[] = []
  const stack: string[] = []
  const tagRe = /<[^>]*>/g
  let index = 0
  let match: RegExpExecArray | null

  while ((match = tagRe.exec(source))) {
    out.push(source.slice(index, match.index))
    index = tagRe.lastIndex
    const raw = match[0]
    // Объявления, комментарии и DOCTYPE не участвуют в балансе тегов.
    if (raw.startsWith('<?') || raw.startsWith('<!')) {
      out.push(raw)
      continue
    }
    if (raw.startsWith('</')) {
      const name = raw.slice(2, -1).trim().toLowerCase()
      const at = stack.lastIndexOf(name)
      if (at === -1) continue
      // Вложенные теги, которые автор файла забыл закрыть, закрываем сами.
      for (let i = stack.length - 1; i > at; i--) out.push(`</${stack[i]}>`)
      stack.length = at
      out.push(raw)
      continue
    }
    const name = raw.match(/^<\s*([^\s/>]+)/)?.[1].toLowerCase() ?? ''
    out.push(raw)
    if (name && !raw.endsWith('/>') && !FB2_VOID_TAGS.has(name)) stack.push(name)
  }

  out.push(source.slice(index))
  for (const name of stack.reverse()) out.push(`</${name}>`)
  return out.join('')
}

/** Достаёт текст тела FB2, включая заголовки разделов (<title>). */
export function parseFb2(xml: string): ParsedBook {
  let doc = new DOMParser().parseFromString(xml, 'application/xml')
  if (doc.querySelector('parsererror')) {
    doc = new DOMParser().parseFromString(repairFb2Xml(xml), 'application/xml')
  }
  if (doc.querySelector('parsererror')) throw new Error('fb2-invalid')

  const docInfo = doc.querySelector('description > title-info')
  const title = normalizeDashes((docInfo?.querySelector('book-title')?.textContent ?? '').trim())
  const author = normalizeDashes(
    [
      docInfo?.querySelector('author > first-name')?.textContent,
      docInfo?.querySelector('author > last-name')?.textContent,
    ]
      .filter((part) => (part ?? '').trim().length > 0)
      .join(' '),
  )

  const chapters: BookChapter[] = []
  const bodies = doc.body ? [doc.body] : Array.from(doc.querySelectorAll('body'))
  // Отдельное тело примечаний (name="notes") — не главы, а источник текста сносок.
  const noteBodies = bodies.filter((b) => /note|comment/i.test(b.getAttribute('name') ?? ''))
  const mainBodies = bodies.filter((b) => !noteBodies.includes(b))
  const notes = fb2Notes(noteBodies)
  const sections = mainBodies.flatMap((b) => Array.from(b.querySelectorAll('section')))

  // Картинки FB2 лежат в <binary id="..." content-type="...">base64</binary>
  const binaries = new Map<string, string>()
  for (const bin of doc.querySelectorAll('binary')) {
    const id = bin.getAttribute('id') ?? ''
    const contentType = bin.getAttribute('content-type') ?? 'image/jpeg'
    const content = (bin.textContent ?? '').replace(/\s+/g, '')
    if (id && content) {
      try {
        const binStr = atob(content)
        const bytes = new Uint8Array(binStr.length)
        for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i)
        binaries.set(id, bytesToImageSrc(bytes, contentType))
      } catch {
        // битый base64 — пропускаем картинку
      }
    }
  }

  if (sections.length === 0) {
    chapters.push({ title: '', paragraphs: paragraphsFromNodes(mainBodies[0]?.childNodes ?? [], binaries, notes) })
  } else {
    for (const section of sections) {
      const titleNode = section.querySelector(':scope > title')
      const chapterTitle = titleNode
        ? normalizeDashes(
            [...titleNode.querySelectorAll(':scope > p, :scope > subtitle')]
              .map((t) => (t.textContent ?? '').trim())
              .filter(Boolean)
              .join('. '),
          )
        : ''
      const cloned = section.cloneNode(true) as Element
      cloned.querySelector(':scope > title')?.remove()
      const paragraphs = paragraphsFromNodes(cloned.childNodes, binaries, notes)
      chapters.push({
        title: chapterTitle || '',
        paragraphs,
      })
    }
  }

  // Основной текст без секций — плоский body (без notes).
  if (chapters.length === 0 && mainBodies.length > 0) {
    chapters.push({ title: '', paragraphs: paragraphsFromNodes(mainBodies[0].childNodes, binaries, notes) })
  }

  const cleaned = chapters.filter((c) => c.paragraphs.length > 0)
  if (cleaned.length === 0) throw new Error('fb2-empty')
  return {
    title: title || 'Без названия',
    author: author || '',
    chapters: cleaned,
  }
}

/** Текст сносок из FB2-тела <body name="notes">: section id → текст. */
function fb2Notes(noteBodies: Element[]): Map<string, string> {
  const notes = new Map<string, string>()
  for (const body of noteBodies) {
    for (const section of body.querySelectorAll('section')) {
      const id = section.getAttribute('id')
      if (!id) continue
      const cloned = section.cloneNode(true) as Element
      cloned.querySelector(':scope > title')?.remove()
      const text = collapseSpaces(cloned.textContent ?? '')
      if (text) notes.set(id, text)
    }
  }
  return notes
}

function collapseSpaces(text: string): string {
  return normalizeDashes(text.replace(/[ \t\r\n]+/g, ' ').trim())
}

function paragraphsFromNodes(
  nodes: Iterable<Node>,
  binaries?: Map<string, string>,
  notes?: Map<string, string>,
): BookParagraph[] {
  const out: BookParagraph[] = []
  for (const node of nodes) {
    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as Element
      const tag = el.tagName.toLowerCase()
      if (tag === 'title') continue
      // Пустые абзацы FB2 используют как разделители — пропускаем.
      if (tag === 'empty-line') continue
      // Картинка: <image l:href="#id"/> → data URI из <binary id="id">
      if (tag === 'image' && binaries) {
        const href =
          el.getAttributeNS('http://www.gribuser.ru/xml/fictionbook/2.0/link', 'href') ??
          el.getAttribute('l:href') ??
          el.getAttribute('href') ??
          ''
        const id = href.replace(/^#/, '')
        const uri = binaries.get(id)
        if (uri) out.push({ text: '', segments: [], image: uri })
        continue
      }
    }
    const segments = segmentsFromNodes(node.childNodes.length ? node.childNodes : [node], undefined, notes)
    if (segments.length === 0) continue
    // Крайние пробелы убираем только по краям абзаца, внутри — оставляем.
    segments[0].text = segments[0].text.replace(/^\s+/, '')
    const last = segments[segments.length - 1]
    last.text = last.text.replace(/\s+$/, '')
    const clean = segments.filter((s) => s.text.trim().length > 0)
    if (clean.length === 0) continue
    const text = clean.map((s) => s.text).join('')
    if (text) out.push({ text, segments: clean })
  }
  return out
}

function binPath(base: string, path: string): string {
  return resolveZipPath(base, path)
}

/** Ищет файл в ZIP по возможным вариантам пути (кодировка, чувствительность регистра). */
function zipLookup(zip: Record<string, Uint8Array>, path: string): Uint8Array | null {
  const variants = new Set<string>([path, safeDecode(path), safeDecode(encodeURI(path))])
  // Прямое совпадение
  for (const v of variants) if (zip[v]) return zip[v]
  // Без учёта регистра (некоторые EPUB ломают регистр путей)
  const lower = new Map<string, Uint8Array>()
  for (const key of Object.keys(zip)) lower.set(key.toLowerCase(), zip[key])
  for (const v of variants) {
    const hit = lower.get(v.toLowerCase())
    if (hit) return hit
  }
  return null
}

const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
}

/** Байты → data URI (fallback для сред без createObjectURL, например jsdom). */
function bytesToDataUri(bytes: Uint8Array, mime: string): string {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return `data:${mime};base64,${btoa(binary)}`
}

/** Байты → src для <img>: Blob-URL в браузере, data URI как fallback (jsdom). */
function bytesToImageSrc(bytes: Uint8Array, mime: string): string {
  try {
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      return URL.createObjectURL(new Blob([bytes], { type: mime }))
    }
  } catch {
    // jsdom: нет createObjectURL — используем data URI
  }
  return bytesToDataUri(bytes, mime)
}

/** src картинки из EPUB → data URI (путь разрешается относительно главы). */
function epubImageUri(
  zip: Record<string, Uint8Array>,
  src: string,
  chapterDir: string,
): string | undefined {
  if (!src || src.startsWith('data:')) return src || undefined
  const clean = src.split('#')[0]
  if (!clean) return undefined
  const ext = clean.split('.').pop()?.toLowerCase() ?? ''
  const bytes = zipLookup(zip, binPath(chapterDir, clean))
  if (!bytes) return undefined
  return bytesToImageSrc(bytes, MIME_BY_EXT[ext] ?? 'application/octet-stream')
}

/** Заголовок главы: тело документа, затем <title>; мусор вроде «Unknown» игнорируем. */
function chapterTitleFrom(doc: Document): string {
  const junk = (t: string) => !t || /^(unknown|untitled|без названия)$/i.test(t)
  for (const el of doc.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
    const t = normalizeDashes((el.textContent ?? '').trim())
    if (!junk(t)) return t
  }
  const headTitle = normalizeDashes((doc.querySelector('title')?.textContent ?? '').trim())
  return junk(headTitle) ? '' : headTitle
}

/**
 * Тексты сносок EPUB: находим ссылки-сноски (noteref) и берём текст их цели.
 * Цель может быть в том же файле или в файле сносок (notes.xhtml) из манифеста.
 */
function epubNotes(
  doc: Document,
  zip: Record<string, Uint8Array>,
  chapterDir: string,
  zipCache: Map<string, Document | null>,
): Map<string, string> {
  const notes = new Map<string, string>()
  const targets = new Set<string>()
  for (const a of doc.querySelectorAll('a[href]')) {
    const href = a.getAttribute('href') ?? ''
    const refText = collapseSpaces(a.textContent ?? '')
    const epubType = epubTypeAttr(a)
    const looksLikeRef =
      /(^|\s)(noteref|footnote|note)(\s|$)/i.test(epubType) ||
      (refText.length <= 6 && /^[0-9[\]()*†‡§¶]+$/.test(refText) && href.includes('#'))
    if (!looksLikeRef) continue
    const [file, id] = href.split('#')
    if (!id) continue
    targets.add(id)
    let target: Element | null = file ? null : doc.getElementById(id)
    if (file) {
      // Цель в другом файле — открываем его из ZIP (кэшируем разбор).
      const path = binPath(chapterDir, safeDecode(file))
      let targetDoc = zipCache.get(path) ?? null
      if (!zipCache.has(path)) {
        const bytes = zipLookup(zip, path)
        targetDoc = bytes ? new DOMParser().parseFromString(strFromU8(bytes), 'text/html') : null
        zipCache.set(path, targetDoc)
      }
      target = targetDoc?.getElementById(id) ?? null
    }
    if (!target) continue
    const text = noteTextFromTarget(target)
    if (text) notes.set(id, text)
  }
  return notes
}

/** Текст примечания: убираем обратные ссылки («назад», ↑) и дублирование номера. */
function noteTextFromTarget(target: Element): string {
  const cloned = target.cloneNode(true) as Element
  for (const a of cloned.querySelectorAll('a')) {
    // Обратная ссылка на место в тексте — короткая пометка.
    const t = collapseSpaces(a.textContent ?? '')
    if (t.length <= 3) a.remove()
  }
  return collapseSpaces(cloned.textContent ?? '')
}

/** Блок внутри сноски/примечания — в тексте главы его не дублируем. */
function isNoteContainer(element: Element): boolean {
  let node: Element | null = element
  while (node) {
    if (node.tagName.toLowerCase() === 'aside') return true
    if (/footnote|endnote|rearnote|doc-footnote/i.test(epubTypeAttr(node))) return true
    node = node.parentElement
  }
  return false
}

interface TocTarget {
  path: string
  fragment: string
  title: string
  depth: number
}

interface SpinePage {
  /** Путь XHTML внутри ZIP. */
  path: string
  /** Порядковый номер среди непустых страниц spine. */
  index: number
  /** Собственный заголовок страницы (первый h1–h6 или <title>). */
  title: string
  paragraphs: BookParagraph[]
  /** Якорь TOC → индекс абзаца, с которого начинается фрагмент. */
  fragmentIndex: Map<string, number>
}

interface ChapterBoundary {
  pageIndex: number
  paragraphIndex: number
  title: string
  depth: number
}

function dirOf(path: string): string {
  return path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''
}

/** Сравнение заголовков без регистра, ё и пунктуации. */
function normalizeForCompare(text: string): string {
  return text
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}]+/gu, '')
}

/** Служебные разделы TOC: они не должны становиться «главами» книги. */
function isJunkHeading(text: string): boolean {
  const clean = text.trim().toLowerCase()
  if (!clean) return true
  return /^(cover|title ?page|copyright|contents|table of contents|toc|about this ebook|обложка|титул(ьный лист)?|содержание|оглавление|аннотация|выходные данные)$/i.test(
    clean,
  )
}

function resolveTocHref(fromDir: string, href: string): { path: string; fragment: string } {
  const clean = safeDecode(href.trim())
  if (!clean || clean.startsWith('http:') || clean.startsWith('https:') || clean.startsWith('data:')) {
    return { path: '', fragment: '' }
  }
  const hash = clean.indexOf('#')
  const rawPath = hash >= 0 ? clean.slice(0, hash) : clean
  const fragment = hash >= 0 ? clean.slice(hash + 1) : ''
  return {
    path: rawPath ? resolveZipPath(fromDir, rawPath) : '',
    fragment,
  }
}

/** `epub:type` в HTML-разборе: getAttributeNS не видит префикс, поэтому оба варианта. */
function epubTypeAttr(element: Element): string {
  return (
    element.getAttributeNS('http://www.idpf.org/2007/ops', 'type') ??
    element.getAttribute('epub:type') ??
    ''
  )
}

function walkNavList(list: Element, depth: number, fromDir: string, out: TocTarget[]): void {
  for (const li of Array.from(list.children)) {
    if (li.tagName.toLowerCase() !== 'li') continue
    const children = Array.from(li.children)
    const anchor = children.find((child) => child.tagName.toLowerCase() === 'a')
    if (anchor) {
      const href = anchor.getAttribute('href') ?? ''
      const title = collapseSpaces(anchor.textContent ?? '')
      const target = resolveTocHref(fromDir, href)
      if (title && target.path) out.push({ ...target, title, depth })
    }
    const sublist = children.find((child) => ['ol', 'ul'].includes(child.tagName.toLowerCase()))
    if (sublist) walkNavList(sublist, depth + 1, fromDir, out)
  }
}

/** EPUB3: <nav epub:type="toc"><ol><li><a href=…>. */
function parseNavDoc(doc: Document, navDir: string, out: TocTarget[]): void {
  const navs = Array.from(doc.querySelectorAll('nav'))
  const toc =
    navs.find((nav) => /(^|\s)toc(\s|$)/i.test(epubTypeAttr(nav))) ??
    navs.find((nav) => nav.querySelector('a[href]'))
  const list = toc?.querySelector('ol, ul') ?? doc.querySelector('ol, ul')
  if (list) walkNavList(list, 1, navDir, out)
}

function walkNavPoints(parent: Element, depth: number, ncxDir: string, out: TocTarget[]): void {
  for (const point of Array.from(parent.children)) {
    if (point.localName.toLowerCase() !== 'navpoint') continue
    const label = Array.from(point.children).find((child) => child.localName.toLowerCase() === 'navlabel')
    const content = Array.from(point.children).find((child) => child.localName.toLowerCase() === 'content')
    const title = collapseSpaces(label?.querySelector('text')?.textContent ?? '')
    const src = content?.getAttribute('src') ?? ''
    const target = resolveTocHref(ncxDir, src)
    if (title && target.path) out.push({ ...target, title, depth })
    walkNavPoints(point, depth + 1, ncxDir, out)
  }
}

/** EPUB2: NCX <navMap><navPoint>. */
function parseNcxDoc(doc: Document, ncxDir: string, out: TocTarget[]): void {
  const navMap = Array.from(doc.getElementsByTagName('*')).find(
    (element) => element.localName.toLowerCase() === 'navmap',
  )
  if (navMap) walkNavPoints(navMap, 1, ncxDir, out)
}

/**
 * Собирает оглавление: сначала EPUB3 nav, затем EPUB2 NCX.
 * Пути TOC разрешаются относительно самого файла оглавления, а не OPF.
 */
function readTocTargets(
  manifestItems: Map<string, { href: string; mediaType: string; properties: string }>,
  zip: Record<string, Uint8Array>,
  base: string,
  spineEl: Element | null,
): TocTarget[] {
  const items = [...manifestItems.values()]
  const targets: TocTarget[] = []

  const navItem =
    items.find((item) => item.properties.split(/\s+/).includes('nav')) ??
    items.find((item) => /(^|\/)(nav|toc|contents)\.x?html?$/i.test(item.href))
  if (navItem) {
    const path = binPath(base, safeDecode(navItem.href))
    const bytes = zipLookup(zip, path)
    if (bytes) {
      const doc = new DOMParser().parseFromString(strFromU8(bytes), 'text/html')
      parseNavDoc(doc, dirOf(path), targets)
    }
  }
  if (targets.length > 0) return targets

  const tocId = spineEl?.getAttribute('toc') ?? ''
  const ncxItem =
    manifestItems.get(tocId) ??
    items.find((item) => item.mediaType === 'application/x-dtbncx+xml' || /\.ncx$/i.test(item.href))
  if (ncxItem) {
    const path = binPath(base, safeDecode(ncxItem.href))
    const bytes = zipLookup(zip, path)
    if (bytes) {
      const doc = new DOMParser().parseFromString(strFromU8(bytes), 'application/xml')
      if (!doc.querySelector('parsererror')) parseNcxDoc(doc, dirOf(path), targets)
    }
  }
  return targets
}

/** Позиции TOC → границы глав. Пустые и служебные пункты отбрасываем. */
function tocBoundaries(pages: SpinePage[], targets: TocTarget[]): ChapterBoundary[] {
  const pageByPath = new Map(pages.map((page) => [page.path, page]))
  const boundaries: ChapterBoundary[] = []
  const byPosition = new Map<string, number>()

  for (const target of targets) {
    if (isJunkHeading(target.title)) continue
    const page = pageByPath.get(target.path)
    if (!page || page.paragraphs.length === 0) continue
    const paragraphIndex = target.fragment
      ? page.fragmentIndex.get(target.fragment) ?? 0
      : 0
    const key = `${page.index}:${paragraphIndex}`
    const existing = byPosition.get(key)
    if (existing !== undefined) {
      // На одну позицию могут указывать «Часть» и «Глава»: оставляем более
      // конкретный (глубокий) пункт, иначе глава получит название части.
      if (target.depth > boundaries[existing].depth) {
        boundaries[existing] = { pageIndex: page.index, paragraphIndex, title: target.title, depth: target.depth }
      }
      continue
    }
    byPosition.set(key, boundaries.length)
    boundaries.push({ pageIndex: page.index, paragraphIndex, title: target.title, depth: target.depth })
  }

  boundaries.sort((a, b) => a.pageIndex - b.pageIndex || a.paragraphIndex - b.paragraphIndex)
  return boundaries.filter((boundary, index) => {
    const prev = boundaries[index - 1]
    return !prev || prev.pageIndex !== boundary.pageIndex || prev.paragraphIndex !== boundary.paragraphIndex
  })
}

/** Запасной вариант без TOC: границы по заголовкам одного уровня. */
function headingBoundaries(pages: SpinePage[]): ChapterBoundary[] {
  const collect = (level: 1 | 2 | 3): ChapterBoundary[] => {
    const out: ChapterBoundary[] = []
    for (const page of pages) {
      page.paragraphs.forEach((paragraph, paragraphIndex) => {
        if (paragraph.heading === level && paragraph.text.trim()) {
          out.push({
            pageIndex: page.index,
            paragraphIndex,
            title: paragraph.text.trim(),
            depth: level,
          })
        }
      })
    }
    return out
  }

  const byH1 = collect(1)
  if (byH1.length >= 2) return byH1
  const byH2 = collect(2)
  if (byH2.length >= 2) return byH2
  const byH3 = collect(3)
  if (byH3.length >= 2) return byH3

  // Последний шанс: страница начинается с заголовка, а не с продолжения текста.
  const starts: ChapterBoundary[] = []
  for (const page of pages) {
    const first = page.paragraphs[0]
    if (first?.heading && first.text.trim()) {
      starts.push({
        pageIndex: page.index,
        paragraphIndex: 0,
        title: first.text.trim(),
        depth: first.heading,
      })
    }
  }
  return starts
}

function hasVisibleContent(paragraphs: BookParagraph[]): boolean {
  return paragraphs.some((paragraph) => paragraph.text.trim().length > 0 || !!paragraph.image)
}

/** Убирает дублирующий заголовок в начале главы: его рисует интерфейс. */
function stripLeadingHeading(paragraphs: BookParagraph[], title: string): BookParagraph[] {
  if (!title) return paragraphs
  const firstIndex = paragraphs.findIndex((paragraph) => paragraph.text.trim() || paragraph.image)
  const first = paragraphs[firstIndex]
  if (!first?.heading) return paragraphs
  const heading = normalizeForCompare(first.text)
  const boundaryTitle = normalizeForCompare(title)
  if (!heading || !boundaryTitle) return paragraphs
  if (heading === boundaryTitle || heading.includes(boundaryTitle) || boundaryTitle.includes(heading)) {
    return [...paragraphs.slice(0, firstIndex), ...paragraphs.slice(firstIndex + 1)]
  }
  return paragraphs
}

/** Собирает главы из страниц spine по найденным границам. */
function buildChapters(pages: SpinePage[], boundaries: ChapterBoundary[]): BookChapter[] {
  const flat: Array<{ pageIndex: number; paragraphIndex: number; paragraph: BookParagraph }> = []
  for (const page of pages) {
    page.paragraphs.forEach((paragraph, paragraphIndex) => {
      flat.push({ pageIndex: page.index, paragraphIndex, paragraph })
    })
  }
  if (flat.length === 0) return []
  if (boundaries.length === 0) {
    const title = pages.find((page) => page.paragraphs.length > 0)?.title ?? ''
    return [{ title, paragraphs: flat.map((item) => item.paragraph) }]
  }

  // Индекс первого абзаца для каждой границы.
  const starts: Array<{ index: number; boundary: ChapterBoundary }> = []
  for (const boundary of boundaries) {
    const index = flat.findIndex(
      (item) =>
        item.pageIndex > boundary.pageIndex ||
        (item.pageIndex === boundary.pageIndex && item.paragraphIndex >= boundary.paragraphIndex),
    )
    if (index === -1) continue
    if (starts[starts.length - 1]?.index === index) continue
    starts.push({ index, boundary })
  }
  if (starts.length === 0) return [{ title: '', paragraphs: flat.map((item) => item.paragraph) }]

  const chapters: BookChapter[] = []
  let front = flat.slice(0, starts[0].index).map((item) => item.paragraph)

  for (let i = 0; i < starts.length; i++) {
    const start = starts[i].index
    const end = i + 1 < starts.length ? starts[i + 1].index : flat.length
    const paragraphs = flat.slice(start, end).map((item) => item.paragraph)

    // Фронтматтер (титул, выходные данные, обложка) — отдельный раздел, а не
    // начало первой главы. Совсем пустой/только заголовок — не показываем.
    if (i === 0 && front.length > 0) {
      const frontText = front.reduce((sum, paragraph) => sum + paragraph.text.trim().length, 0)
      const frontHasBody =
        front.some((paragraph) => paragraph.text.trim() && !paragraph.heading) ||
        front.some((paragraph) => !!paragraph.image)
      if (frontText > 120 || frontHasBody) {
        const frontTitle = pages[0]?.title && !isJunkHeading(pages[0].title) ? pages[0].title : 'Начало'
        chapters.push({ title: frontTitle, paragraphs: front })
      }
      front = []
    }

    const cleaned = stripLeadingHeading(paragraphs, starts[i].boundary.title)
    if (!hasVisibleContent(cleaned)) continue
    chapters.push({ title: starts[i].boundary.title, paragraphs: cleaned })
  }

  if (chapters.length === 0) return [{ title: '', paragraphs: flat.map((item) => item.paragraph) }]
  return chapters
}

/** Разбирает EPUB: контейнер → OPF → TOC/spine → главы. */
export function parseEpub(
  buffer: ArrayBuffer,
  limits: ParseLimits = DEFAULT_PARSE_LIMITS,
): ParsedBook {
  let unpacked = 0
  const zip = unzipSync(new Uint8Array(buffer), {
    filter: (file) => {
      // fflate: size — сжатый размер, originalSize — распакованный.
      unpacked += file.originalSize
      if (file.originalSize > limits.maxEntryBytes) throw new Error('epub-entry-too-large')
      if (unpacked > limits.maxUnpackedBytes) throw new Error('epub-too-large')
      if (file.originalSize > 1024 && file.size > 0 && file.originalSize / file.size > limits.maxCompressionRatio) {
        throw new Error('epub-compression-ratio')
      }
      return true
    },
  })
  const zipCache = new Map<string, Document | null>()

  const containerBytes = zip['META-INF/container.xml']
  if (!containerBytes) throw new Error('epub-container-missing')
  const containerXml = strFromU8(containerBytes)
  const containerDoc = new DOMParser().parseFromString(containerXml, 'application/xml')
  const opfPathRaw = containerDoc.querySelector('rootfile')?.getAttribute('full-path') ?? ''
  const opfPath = resolveZipPath('', opfPathRaw)
  if (!opfPath) throw new Error('epub-opf-missing')

  const opfBytes = zip[opfPath]
  if (!opfBytes) throw new Error('epub-opf-missing')
  const manifest = new DOMParser().parseFromString(strFromU8(opfBytes), 'application/xml')
  if (manifest.querySelector('parsererror')) throw new Error('epub-opf-invalid')

  const titleEl = manifest.querySelector('metadata > *|title, metadata > dc\\:title')
  const authorEl = manifest.querySelector('metadata > *|creator, metadata > dc\\:creator')

  const base = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/')) : ''
  const manifestItems = new Map<string, { href: string; mediaType: string; properties: string }>()
  for (const item of manifest.querySelectorAll('manifest > item')) {
    const id = item.getAttribute('id') ?? ''
    const href = item.getAttribute('href') ?? ''
    if (id && href) {
      manifestItems.set(id, {
        href,
        mediaType: item.getAttribute('media-type') ?? '',
        properties: item.getAttribute('properties') ?? '',
      })
    }
  }

  const spineEl = manifest.querySelector('spine')
  const tocTargets = readTocTargets(manifestItems, zip, base, spineEl)
  const fragmentsByPath = new Map<string, Set<string>>()
  for (const target of tocTargets) {
    if (!target.fragment) continue
    const set = fragmentsByPath.get(target.path) ?? new Set<string>()
    set.add(target.fragment)
    fragmentsByPath.set(target.path, set)
  }

  const pages: SpinePage[] = []
  for (const itemref of manifest.querySelectorAll('spine > itemref')) {
    const idref = itemref.getAttribute('idref') ?? ''
    const entry = manifestItems.get(idref)
    if (!entry) continue
    const isHtml = entry.mediaType === 'application/xhtml+xml' || entry.href.endsWith('.xhtml') || entry.href.endsWith('.html')
    if (!isHtml) continue
    const filePath = binPath(base, safeDecode(entry.href))
    const html = zipLookup(zip, filePath)
    if (!html) continue
    const doc = new DOMParser().parseFromString(strFromU8(html), 'text/html')
    const pageTitle = chapterTitleFrom(doc)
    const paragraphs: BookParagraph[] = []
    const chapterDir = dirOf(filePath)
    const body = doc.body
    /** Индекс абзаца для каждого элемента из items (для якорей TOC). */
    const itemParagraph: number[] = []
    let items: Element[] = []

    if (body) {
      const notes = epubNotes(doc, zip, chapterDir, zipCache)
      const blockSelector = 'p, h1, h2, h3, h4, h5, h6, blockquote, li, td'
      const blocks = [...body.querySelectorAll(blockSelector)].filter(
        (b) => !b.querySelector('p, blockquote') && !isNoteContainer(b),
      )
      const imageEls = [...body.querySelectorAll('img, image')]
      // Текстовые блоки и картинки в порядке документа.
      items = [...blocks, ...imageEls].sort((a, b) =>
        a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
      )
      items.forEach((item, index) => {
        itemParagraph[index] = paragraphs.length
        const tag = item.tagName.toLowerCase()
        // Картинка (img или svg image с xlink:href/href)
        if (tag === 'img' || tag === 'image') {
          const src = item.getAttribute('src')
            ?? item.getAttribute('xlink:href')
            ?? item.getAttribute('href')
            ?? ''
          const alt = item.getAttribute('alt') ?? undefined
          const uri = epubImageUri(zip, src, chapterDir)
          if (uri) paragraphs.push({ text: '', segments: [], image: uri, alt })
          return
        }
        const heading = ({ h1: 1, h2: 2, h3: 3, h4: 3, h5: 3, h6: 3 } as Record<string, 1 | 2 | 3>)[tag]
        const blockquote = tag === 'blockquote'
        // Сегменты уже с нормализованными пробелами (переносы схлопнуты).
        const segments = cleanSegments(segmentsFromNodes(item.childNodes, undefined, notes))
        if (segments.length === 0) return
        const text = segments.map((s) => s.text).join('')
        paragraphs.push({ text, heading, blockquote: blockquote || undefined, segments })
      })
      // Если структура редкая (всё в одном <pre> и т. д.) — разрезаем по двойным переносам.
      if (paragraphs.length === 0) {
        for (const p of splitParagraphs(body.textContent ?? '')) {
          paragraphs.push(plainParagraph(p))
        }
        itemParagraph.length = 0
        itemParagraph.push(0)
        items = []
      }
    }

    const fragmentIndex = new Map<string, number>()
    const wantedFragments = fragmentsByPath.get(filePath)
    if (wantedFragments && body) {
      for (const id of wantedFragments) {
        const element = doc.getElementById(id)
        if (!element) continue
        let blockIndex = items.findIndex((item) => item === element || item.contains(element))
        if (blockIndex === -1) {
          blockIndex = items.findIndex(
            (item) => (item.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
          )
        }
        fragmentIndex.set(
          id,
          blockIndex >= 0 ? itemParagraph[blockIndex] ?? paragraphs.length : paragraphs.length,
        )
      }
    }

    if (paragraphs.length === 0) continue
    pages.push({
      path: filePath,
      index: pages.length,
      title: pageTitle,
      paragraphs,
      fragmentIndex,
    })
  }

  // Если TOC даёт хотя бы две реальные границы — доверяем ему. Иначе делим
  // по заголовкам одного уровня, а не по каждому файлу spine.
  const toc = tocBoundaries(pages, tocTargets)
  const boundaries = toc.length >= 2 ? toc : headingBoundaries(pages)
  const chapters = buildChapters(pages, boundaries)

  if (chapters.length === 0) throw new Error('epub-empty')
  return {
    title: normalizeDashes((titleEl?.textContent ?? '').trim()) || 'Без названия',
    author: authorEl ? normalizeDashes((authorEl.textContent ?? '').trim()) : '',
    chapters,
  }
}

export type BookFormat = 'txt' | 'fb2' | 'epub'

/** Убирает лишние пробелы по краям сегментов и выбрасывает пустые. */
function cleanSegments(segments: ParagraphSegment[]): ParagraphSegment[] {
  const out = segments
    .map((s, i) => {
      let text = s.text.replace(/^[ \t]+/, i === 0 ? '' : ' ')
      if (i === segments.length - 1) text = text.replace(/[ \t]+$/, '')
      return { ...s, text: text.replace(/[ \t]{2,}/g, ' ') }
    })
    .filter((s) => s.text.trim().length > 0)
  // Схлопываем соседние сегменты с одинаковым форматированием.
  const merged: ParagraphSegment[] = []
  const flags = (s: ParagraphSegment) => `${s.bold ? 1 : 0}${s.italic ? 1 : 0}${s.sub ? 1 : 0}${s.sup ? 1 : 0}${s.strike ? 1 : 0}`
  for (const s of out) {
    const prev = merged[merged.length - 1]
    if (prev && flags(prev) === flags(s)) prev.text += s.text
    else merged.push({ ...s })
  }
  return merged
}

export function detectFormat(filename: string): BookFormat {
  const ext = filename.split('.').pop()?.toLowerCase() ?? ''
  if (ext === 'fb2') return 'fb2'
  if (ext === 'epub') return 'epub'
  if (TEXT_EXTENSIONS.has(ext)) return 'txt'
  throw new Error(`unsupported-format:${ext}`)
}

/** Разбирает файл книги в унифицированном виде. */
export async function parseBookFile(
  file: File,
  limits: ParseLimits = DEFAULT_PARSE_LIMITS,
): Promise<ParsedBook> {
  if (file.size > limits.maxFileBytes) throw new Error('file-too-large')
  const format = detectFormat(file.name)
  if (format === 'txt') {
    const raw = decodeText(await file.arrayBuffer())
    const { text, title: metaTitle, author } = stripGutenbergWrapper(raw)
    const chapters = splitTextIntoChapters(text).filter((chapter) => chapter.paragraphs.length > 0)
    if (chapters.length === 0) throw new Error('txt-empty')
    const title = metaTitle || detectTitle(text, file.name)
    return { title, author, chapters }
  }
  if (format === 'fb2') {
    return parseFb2(decodeText(await file.arrayBuffer()))
  }
  return parseEpub(await file.arrayBuffer(), limits)
}
