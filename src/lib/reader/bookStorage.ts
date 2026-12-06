import type { BookChapter, BookParagraph } from './parse'
import { plainParagraph } from './parse'
import type { Highlight } from './highlights'
import { openBytes, openJson, sealBytes, sealJson, type Sealed, type SealedBytes } from '../crypto'

export interface StoredBook {
  id: string
  /** Владелец данных: id пользователя или 'guest' без входа. */
  ownerId: string
  title: string
  author: string
  addedAt: number
  chapters: BookChapter[]
  /** Где остановился читатель: глава, страница в ней и абзац (для совместимости). */
  location: { chapter: number; paragraph: number; page: number }
  /** Общий прогресс чтения 0..1, обновляется читалкой. */
  progress: number
  /** Сохранённые выделения-заметки. */
  highlights?: Highlight[]
}

export interface BookMeta {
  id: string
  title: string
  author: string
  addedAt: number
  chapterCount: number
  /** Прогресс 0..1. */
  progress: number
}

export interface BookExport {
  id: string
  title: string
  author: string
  addedAt: number
  chapterCount: number
  progress: number
  highlights: Highlight[]
}

const DB_NAME = 'reedup-reader'
const DB_VERSION = 3
/** Небольшое состояние книги: название, позиция, прогресс, выделения. */
const BOOKS_STORE = 'books'
/** Неизменяемый текст книги — шифруется отдельно, чтобы листание не трогало мегабайты. */
const CONTENT_STORE = 'content'
/** Байты картинок: отдельные записи, чтобы не упереться в лимит IDB на одну запись. */
const IMAGES_STORE = 'images'
/** Ссылка на картинку в сохранённой записи: imgref:<индекс>. */
const IMAGE_REF_PREFIX = 'imgref:'

interface SealedState extends Sealed {
  ownerId: string
}

interface StatePayload {
  id: string
  title: string
  author: string
  addedAt: number
  location: { chapter: number; paragraph: number; page: number }
  progress: number
  highlights: Highlight[]
  chapterCount: number
  contentStored: boolean
}

interface ContentPayload {
  chapters: BookChapter[]
}

type StateValue = SealedState | StoredBook

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(BOOKS_STORE)) db.createObjectStore(BOOKS_STORE)
      if (!db.objectStoreNames.contains(CONTENT_STORE)) db.createObjectStore(CONTENT_STORE)
      if (!db.objectStoreNames.contains(IMAGES_STORE)) db.createObjectStore(IMAGES_STORE)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('indexeddb-open-failed'))
  })
}

function runRequest<T>(store: IDBObjectStore, action: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = store.transaction
    const request = action(store)
    tx.oncomplete = () => resolve(request.result)
    tx.onerror = () => reject(tx.error ?? new Error('indexeddb-failed'))
    tx.onabort = () => reject(tx.error ?? new Error('indexeddb-abort'))
  })
}

function putMany(db: IDBDatabase, storeName: string, entries: Array<{ key: string; value: unknown }>): Promise<void> {
  if (entries.length === 0) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite')
    const store = tx.objectStore(storeName)
    for (const entry of entries) store.put(entry.value, entry.key)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('indexeddb-write-failed'))
    tx.onabort = () => reject(tx.error ?? new Error('indexeddb-abort'))
  })
}

function deleteMany(db: IDBDatabase, storeName: string, keys: string[]): Promise<void> {
  if (keys.length === 0) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite')
    const store = tx.objectStore(storeName)
    for (const key of keys) store.delete(key)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('indexeddb-delete-failed'))
    tx.onabort = () => reject(tx.error ?? new Error('indexeddb-abort'))
  })
}

function getAll<T>(db: IDBDatabase, storeName: string): Promise<T[]> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly')
    const request = tx.objectStore(storeName).getAll()
    tx.oncomplete = () => resolve(request.result as T[])
    tx.onerror = () => reject(tx.error ?? new Error('indexeddb-read-failed'))
  })
}

function hasRecord(db: IDBDatabase, storeName: string, key: string): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly')
    const request = tx.objectStore(storeName).getKey(key)
    tx.oncomplete = () => resolve(request.result !== undefined)
    tx.onerror = () => reject(tx.error ?? new Error('indexeddb-read-failed'))
  })
}

function isUint8ArrayValue(value: unknown): boolean {
  return (
    value instanceof Uint8Array ||
    (typeof ArrayBuffer !== 'undefined' &&
      ArrayBuffer.isView(value) &&
      (value as ArrayBufferView).constructor?.name === 'Uint8Array')
  )
}

function isArrayBufferValue(value: unknown): boolean {
  return value instanceof ArrayBuffer || Object.prototype.toString.call(value) === '[object ArrayBuffer]'
}

function isSealedState(value: unknown): value is SealedState {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Partial<SealedState>
  return (
    candidate.v === 2 &&
    typeof candidate.ownerId === 'string' &&
    isUint8ArrayValue(candidate.iv) &&
    isArrayBufferValue(candidate.data)
  )
}

function isSealedBytes(value: unknown): value is SealedBytes {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Partial<SealedBytes>
  return (
    candidate.v === 2 &&
    typeof candidate.mime === 'string' &&
    isUint8ArrayValue(candidate.iv) &&
    isArrayBufferValue(candidate.data)
  )
}

/** src картинки (data: или blob:) → Blob для хранения. */
async function imageToBlob(src: string): Promise<Blob | null> {
  try {
    if (src.startsWith('blob:')) {
      const res = await fetch(src)
      return await res.blob()
    }
    if (src.startsWith('data:')) {
      const comma = src.indexOf(',')
      const mime = src.slice(5, comma).split(';')[0] || 'application/octet-stream'
      const bin = atob(src.slice(comma + 1))
      const bytes = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
      return new Blob([bytes], { type: mime })
    }
  } catch {
    return null
  }
  return null
}

/** Старые версии хранили абзацы строками — приводим к объектам. */
function normalizeParagraphs(raw: BookChapter['paragraphs']): BookParagraph[] {
  if (!Array.isArray(raw)) return []
  return raw
    .map((p) => {
      if (typeof p === 'string') return plainParagraph(p)
      const text = typeof p?.text === 'string' ? p.text : ''
      const segments = Array.isArray(p?.segments) && p.segments.length > 0
        ? p.segments.filter((s: unknown) => typeof (s as { text?: string })?.text === 'string')
        : [{ text }]
      return { ...p, text, segments }
    })
    .filter((p) => p.text.length > 0 || !!p.image)
}

/** Нормализует старые записи (v2): без владельца, прогресса или страницы. */
function normalizeLegacy(raw: StoredBook): StoredBook {
  return {
    ...raw,
    ownerId: typeof raw.ownerId === 'string' && raw.ownerId ? raw.ownerId : 'guest',
    progress: typeof raw.progress === 'number' && Number.isFinite(raw.progress) ? raw.progress : 0,
    location: {
      chapter: raw.location?.chapter ?? 0,
      paragraph: raw.location?.paragraph ?? 0,
      page: raw.location?.page ?? 0,
    },
    chapters: (raw.chapters ?? []).map((c) => ({ ...c, paragraphs: normalizeParagraphs(c.paragraphs) })),
    highlights: Array.isArray(raw.highlights) ? raw.highlights : [],
  }
}

function statePayload(book: StoredBook, contentStored: boolean): StatePayload {
  return {
    id: book.id,
    title: book.title,
    author: book.author,
    addedAt: book.addedAt,
    location: book.location,
    progress: book.progress,
    highlights: book.highlights ?? [],
    chapterCount: book.chapters.length,
    contentStored,
  }
}

async function readState(db: IDBDatabase, id: string): Promise<{ book: StoredBook; contentStored: boolean } | null> {
  const store = db.transaction(BOOKS_STORE, 'readonly').objectStore(BOOKS_STORE)
  const value = await runRequest<StateValue | undefined>(store, (s) => s.get(id))
  if (!value) return null

  if (isSealedState(value)) {
    const payload = await openJson<StatePayload>(value)
    return {
      book: {
        id: payload.id,
        ownerId: value.ownerId,
        title: payload.title,
        author: payload.author,
        addedAt: payload.addedAt,
        chapters: [],
        location: payload.location,
        progress: payload.progress,
        highlights: payload.highlights ?? [],
      },
      contentStored: payload.contentStored,
    }
  }

  return { book: normalizeLegacy(value), contentStored: false }
}

/** Создаёт копию глав, заменяя встроенные картинки на imgref-ссылки. */
async function prepareChapters(
  chapters: BookChapter[],
): Promise<{ chapters: BookChapter[]; images: Array<{ index: number; blob: Blob }> }> {
  const sources: string[] = []
  const prepared = chapters.map((chapter) => ({
    ...chapter,
    paragraphs: chapter.paragraphs.map((paragraph) => {
      if (!paragraph.image || paragraph.image.startsWith(IMAGE_REF_PREFIX)) return paragraph
      const index = sources.length
      sources.push(paragraph.image)
      return { ...paragraph, image: `${IMAGE_REF_PREFIX}${index}` }
    }),
  }))

  const blobs = await Promise.all(sources.map((src) => imageToBlob(src)))
  const images = blobs.flatMap((blob, index) => (blob ? [{ index, blob }] : []))
  return { chapters: prepared, images }
}

function applyImageRefs(chapters: BookChapter[], urls: Map<string, string>): BookChapter[] {
  return chapters.map((chapter) => ({
    ...chapter,
    paragraphs: chapter.paragraphs.map((paragraph) => {
      if (paragraph.image?.startsWith(IMAGE_REF_PREFIX)) {
        const key = paragraph.image.slice(IMAGE_REF_PREFIX.length)
        return { ...paragraph, image: urls.get(key) ?? paragraph.image }
      }
      return paragraph
    }),
  }))
}

/** Blob-URL, созданные при открытии книг: освобождаем при закрытии. */
const objectUrls = new Map<string, string[]>()

function trackUrl(bookId: string, url: string): void {
  const list = objectUrls.get(bookId) ?? []
  list.push(url)
  objectUrls.set(bookId, list)
}

/** Освобождает Blob-URL книги. Вызывать при закрытии читалки. */
export function releaseBook(bookId: string): void {
  const urls = objectUrls.get(bookId)
  if (!urls) return
  for (const url of urls) URL.revokeObjectURL(url)
  objectUrls.delete(bookId)
}

/** Сохраняет книгу: контент и картинки пишутся один раз, затем обновляется только состояние. */
export async function saveBook(book: StoredBook): Promise<void> {
  const db = await openDb()
  try {
    const contentExists = await hasRecord(db, CONTENT_STORE, book.id)
    let contentStored = contentExists

    if (!contentExists) {
      const { chapters, images } = await prepareChapters(book.chapters)
      const content = await sealJson({ chapters } satisfies ContentPayload)
      await putMany(db, CONTENT_STORE, [{ key: book.id, value: content }])

      await deleteImages(db, book.id)
      // Шифруем по одной картинке: пик памяти меньше, чем при Promise.all на всю книгу.
      const sealedImages: Array<{ key: string; value: SealedBytes }> = []
      for (const { index, blob } of images) {
        const bytes = new Uint8Array(await blob.arrayBuffer())
        sealedImages.push({
          key: `${book.id}:${index}`,
          value: await sealBytes(bytes, blob.type || 'application/octet-stream'),
        })
      }
      await putMany(db, IMAGES_STORE, sealedImages)
      contentStored = true
    }

    const state = await sealJson(statePayload(book, contentStored))
    await putMany(db, BOOKS_STORE, [{ key: book.id, value: { ...state, ownerId: book.ownerId } }])
  } finally {
    db.close()
  }
}

/** Достаёт книгу целиком, если она принадлежит владельцу. */
export async function loadBook(id: string, ownerId: string): Promise<StoredBook | null> {
  const db = await openDb()
  try {
    const state = await readState(db, id)
    if (!state || state.book.ownerId !== ownerId) return null

    let chapters = state.book.chapters
    if (state.contentStored) {
      const store = db.transaction(CONTENT_STORE, 'readonly').objectStore(CONTENT_STORE)
      const value = await runRequest<Sealed | undefined>(store, (s) => s.get(id))
      if (!value) return null
      const content = await openJson<ContentPayload>(value)
      chapters = content.chapters.map((chapter) => ({
        ...chapter,
        paragraphs: normalizeParagraphs(chapter.paragraphs),
      }))
    }

    releaseBook(id)
    const urls = new Map<string, string>()
    const keys = await new Promise<IDBValidKey[]>((resolve, reject) => {
      const tx = db.transaction(IMAGES_STORE, 'readonly')
      const range = IDBKeyRange.bound(`${id}:`, `${id}:\uffff`)
      const request = tx.objectStore(IMAGES_STORE).getAllKeys(range)
      tx.oncomplete = () => resolve(request.result)
      tx.onerror = () => reject(tx.error ?? new Error('indexeddb-read-failed'))
    })
    const values = await new Promise<unknown[]>((resolve, reject) => {
      const tx = db.transaction(IMAGES_STORE, 'readonly')
      const range = IDBKeyRange.bound(`${id}:`, `${id}:\uffff`)
      const request = tx.objectStore(IMAGES_STORE).getAll(range)
      tx.oncomplete = () => resolve(request.result as unknown[])
      tx.onerror = () => reject(tx.error ?? new Error('indexeddb-read-failed'))
    })

    for (let i = 0; i < keys.length; i++) {
      const key = String(keys[i])
      const value = values[i]
      try {
        let blob: Blob | null = null
        if (value instanceof Blob) blob = value
        else if (isSealedBytes(value)) blob = await openBytes(value)
        if (!blob) continue
        const url = URL.createObjectURL(blob)
        trackUrl(id, url)
        urls.set(key.slice(id.length + 1), url)
      } catch {
        // Битая картинка не должна ломать открытие книги.
      }
    }

    return { ...state.book, chapters: applyImageRefs(chapters, urls) }
  } finally {
    db.close()
  }
}

/** Список книг владельца — читает только небольшое состояние. */
export async function listBooks(ownerId: string): Promise<BookMeta[]> {
  const db = await openDb()
  try {
    const all = await getAll<StateValue>(db, BOOKS_STORE)
    const result: BookMeta[] = []
    for (const value of all) {
      try {
        if (isSealedState(value)) {
          if (value.ownerId !== ownerId) continue
          const payload = await openJson<StatePayload>(value)
          result.push({
            id: payload.id,
            title: payload.title,
            author: payload.author,
            addedAt: payload.addedAt,
            chapterCount: payload.chapterCount,
            progress: payload.progress,
          })
        } else if (value && typeof value === 'object' && Array.isArray(value.chapters)) {
          const legacy = normalizeLegacy(value as StoredBook)
          if (legacy.ownerId !== ownerId) continue
          result.push({
            id: legacy.id,
            title: legacy.title,
            author: legacy.author,
            addedAt: legacy.addedAt,
            chapterCount: legacy.chapters.length,
            progress: legacy.progress,
          })
        }
      } catch {
        // Повреждённая запись не должна скрывать остальные книги.
      }
    }
    return result.sort((a, b) => b.addedAt - a.addedAt)
  } finally {
    db.close()
  }
}

async function deleteImages(db: IDBDatabase, bookId: string): Promise<void> {
  const keys = await new Promise<IDBValidKey[]>((resolve, reject) => {
    const tx = db.transaction(IMAGES_STORE, 'readonly')
    const range = IDBKeyRange.bound(`${bookId}:`, `${bookId}:\uffff`)
    const request = tx.objectStore(IMAGES_STORE).getAllKeys(range)
    tx.oncomplete = () => resolve(request.result)
    tx.onerror = () => reject(tx.error ?? new Error('indexeddb-read-failed'))
  })
  await deleteMany(db, IMAGES_STORE, keys.map(String))
}

export async function removeBook(id: string, ownerId: string): Promise<void> {
  const db = await openDb()
  try {
    const state = await readState(db, id)
    if (!state || state.book.ownerId !== ownerId) return
    await deleteMany(db, BOOKS_STORE, [id])
    await deleteMany(db, CONTENT_STORE, [id])
    await deleteImages(db, id)
    releaseBook(id)
  } finally {
    db.close()
  }
}

/** Удаляет все книги владельца (данные профиля). */
export async function wipeOwnerBooks(ownerId: string): Promise<number> {
  const db = await openDb()
  try {
    const all = await getAll<StateValue>(db, BOOKS_STORE)
    const ids: string[] = []
    for (const value of all) {
      try {
        if (isSealedState(value)) {
          if (value.ownerId === ownerId) ids.push((await openJson<StatePayload>(value)).id)
        } else if (value && typeof value === 'object' && Array.isArray(value.chapters)) {
          const legacy = normalizeLegacy(value as StoredBook)
          if (legacy.ownerId === ownerId) ids.push(legacy.id)
        }
      } catch {
        // Пропускаем повреждённые записи.
      }
    }
    for (const id of ids) {
      await deleteMany(db, BOOKS_STORE, [id])
      await deleteMany(db, CONTENT_STORE, [id])
      await deleteImages(db, id)
      releaseBook(id)
    }
    return ids.length
  } finally {
    db.close()
  }
}

/** Метаданные и цитаты для экспорта — без полного текста книг. */
export async function exportOwnerBooks(ownerId: string): Promise<BookExport[]> {
  const db = await openDb()
  try {
    const all = await getAll<StateValue>(db, BOOKS_STORE)
    const result: BookExport[] = []
    for (const value of all) {
      try {
        if (isSealedState(value)) {
          if (value.ownerId !== ownerId) continue
          const payload = await openJson<StatePayload>(value)
          result.push({
            id: payload.id,
            title: payload.title,
            author: payload.author,
            addedAt: payload.addedAt,
            chapterCount: payload.chapterCount,
            progress: payload.progress,
            highlights: payload.highlights ?? [],
          })
        } else if (value && typeof value === 'object' && Array.isArray(value.chapters)) {
          const legacy = normalizeLegacy(value as StoredBook)
          if (legacy.ownerId !== ownerId) continue
          result.push({
            id: legacy.id,
            title: legacy.title,
            author: legacy.author,
            addedAt: legacy.addedAt,
            chapterCount: legacy.chapters.length,
            progress: legacy.progress,
            highlights: legacy.highlights ?? [],
          })
        }
      } catch {
        // Пропускаем повреждённые записи.
      }
    }
    return result
  } finally {
    db.close()
  }
}

/** Прогресс в процентах для библиотеки. */
export function progressPercent(progress: number): number {
  return Math.min(100, Math.max(0, Math.round(progress * 100)))
}

/** Только для тестов: очищает хранилище читалки, не удаляя базу. */
export async function resetReaderDbForTests(): Promise<void> {
  const db = await openDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([BOOKS_STORE, CONTENT_STORE, IMAGES_STORE], 'readwrite')
      tx.objectStore(BOOKS_STORE).clear()
      tx.objectStore(CONTENT_STORE).clear()
      tx.objectStore(IMAGES_STORE).clear()
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error ?? new Error('indexeddb-clear-failed'))
      tx.onabort = () => reject(tx.error ?? new Error('indexeddb-abort'))
    })
  } finally {
    db.close()
  }
  for (const urls of objectUrls.values()) {
    for (const url of urls) URL.revokeObjectURL(url)
  }
  objectUrls.clear()
}
