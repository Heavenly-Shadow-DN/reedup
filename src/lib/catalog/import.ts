/**
 * Загрузка книги из каталога в локальную библиотеку.
 *
 * Текст скачивается через собственный прокси: az.lib.ru отдаёт FB2 только
 * внутри ZIP и не разрешает браузерный CORS. Прокси ограничивает список
 * книг, размер и тип ответа. После скачивания ZIP распаковывается на
 * устройстве, поэтому книга не проходит через сторонние сервисы.
 */
import { unzipSync } from 'fflate'
import { supabaseAnonKey, supabaseUrl } from '../auth'
import { parseBookFile } from '../reader/parse'
import { listBooks, saveBook } from '../reader/bookStorage'
import type { StoredBook } from '../reader/bookStorage'
import type { CatalogBook } from './books'

/** Ограничение на скачивание: больше этого в память не тянем. */
const MAX_BYTES = 64 * 1024 * 1024
/** Ограничение на распакованный FB2: защита от zip-бомбы. */
const MAX_UNCOMPRESSED_BYTES = 128 * 1024 * 1024
const TIMEOUT_MS = 45_000

export type ImportResult = {
  id: string
  /** Книга уже была в библиотеке — повторно не скачивали. */
  reused: boolean
}

function proxyUrl(bookId: string): string | null {
  if (import.meta.env.DEV) return `/api/book-proxy?id=${encodeURIComponent(bookId)}`
  if (supabaseUrl) return `${supabaseUrl}/functions/v1/book-proxy?id=${encodeURIComponent(bookId)}`
  return null
}

async function download(url: string): Promise<Blob> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const headers: Record<string, string> = {}
    // Edge Function проверяет JWT: публичный anon-ключ подходит для вызова.
    if (url.startsWith(`${supabaseUrl}/functions/`)) {
      headers.apikey = supabaseAnonKey
      headers.Authorization = `Bearer ${supabaseAnonKey}`
    }
    const response = await fetch(url, { signal: controller.signal, headers, credentials: 'omit' })
    if (!response.ok) throw new Error(`download-${response.status}`)

    const type = response.headers.get('content-type') ?? ''
    if (type && !/(zip|octet-stream)/i.test(type)) throw new Error('download-bad-content-type')

    const declared = Number(response.headers.get('content-length'))
    if (Number.isFinite(declared) && declared > MAX_BYTES) throw new Error('download-too-large')

    const blob = await response.blob()
    if (blob.size <= 0) throw new Error('download-empty')
    if (blob.size > MAX_BYTES) throw new Error('download-too-large')
    return blob
  } finally {
    clearTimeout(timer)
  }
}

/**
 * az.lib.ru отдаёт FB2 в ZIP. Распаковываем только `.fb2`, остальные файлы
 * (обложки, служебные) пропускаем, чтобы не тратить память.
 */
async function extractFb2(blob: Blob, book: CatalogBook): Promise<File> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new Error('download-not-zip')

  let entries: Record<string, Uint8Array>
  try {
    entries = unzipSync(bytes, {
      filter: (file) =>
        /\.fb2$/i.test(file.name) && file.originalSize <= MAX_UNCOMPRESSED_BYTES,
    })
  } catch {
    throw new Error('download-bad-zip')
  }

  const names = Object.keys(entries).filter((name) => /\.fb2$/i.test(name))
  if (names.length === 0) throw new Error('download-no-fb2')

  const name = names.reduce((largest, current) =>
    entries[current].byteLength > entries[largest].byteLength ? current : largest,
  )
  const data = entries[name]
  if (data.byteLength > MAX_UNCOMPRESSED_BYTES) throw new Error('download-too-large')

  return new File([data], `${book.id}.fb2`, { type: 'application/x-fictionbook+xml' })
}

async function fetchCatalogFile(book: CatalogBook): Promise<File> {
  const proxy = proxyUrl(book.id)
  if (!proxy) throw new Error('download-no-proxy')
  const blob = await download(proxy)
  return extractFb2(blob, book)
}

/** Освобождаем blob-URL картинок, которые парсер создал для предпросмотра. */
function revokePreviewImages(book: StoredBook): void {
  for (const chapter of book.chapters) {
    for (const paragraph of chapter.paragraphs) {
      if (paragraph.image?.startsWith('blob:')) URL.revokeObjectURL(paragraph.image)
    }
  }
}

/**
 * Скачивает и сохраняет книгу. Повторное нажатие «Читать» не создаёт копию:
 * ищем совпадение по названию и автору среди книг этого владельца.
 */
export async function importCatalogBook(
  catalogBook: CatalogBook,
  ownerId: string,
): Promise<ImportResult> {
  const existing = (await listBooks(ownerId)).find(
    (book) =>
      book.title.trim().toLowerCase() === catalogBook.title.trim().toLowerCase() &&
      book.author.trim().toLowerCase() === catalogBook.author.trim().toLowerCase(),
  )
  if (existing) return { id: existing.id, reused: true }

  const file = await fetchCatalogFile(catalogBook)
  const parsed = await parseBookFile(file)

  const book: StoredBook = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    ownerId,
    title: catalogBook.title,
    author: catalogBook.author,
    addedAt: Date.now(),
    chapters: parsed.chapters,
    location: { chapter: 0, paragraph: 0, page: 0 },
    progress: 0,
  }

  try {
    await saveBook(book)
  } finally {
    revokePreviewImages(book)
  }

  return { id: book.id, reused: false }
}

/** Текст ошибки для интерфейса: без технических кодов. */
export function importErrorText(code: string): string {
  if (code.startsWith('download-')) {
    return 'Не удалось скачать книгу. Откройте страницу источника и скачайте FB2 вручную, затем добавьте его в читалке.'
  }
  if (code === 'unsupported-format') return 'Источник отдал файл не в формате FB2.'
  if (code.includes('zip') || code.includes('limit') || code.includes('size')) {
    return 'Файл книги повреждён или слишком большой.'
  }
  return 'Не удалось добавить книгу. Попробуйте другую или скачайте файл вручную.'
}
