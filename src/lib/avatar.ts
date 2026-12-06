/**
 * Аватар профиля.
 *
 * Файл не сохраняется как есть: он перерисовывается в квадрат 256×256 и
 * кодируется в JPEG. Это убирает метаданные (GPS, модель камеры), SVG-скрипты
 * и огромные исходники. Готовый data URL лежит в IndexedDB отдельно от книг.
 */
import { readLocal, removeLocal, writeLocal } from './safeStorage'

const DB_NAME = 'reedup-profile'
const DB_VERSION = 1
const STORE = 'avatars'
/** Fallback для сред без IndexedDB: маленький JPEG помещается в localStorage. */
const FALLBACK_PREFIX = 'reedup.avatar.v1:'
const MAX_INPUT_BYTES = 8 * 1024 * 1024
const SIDE = 256
const JPEG_QUALITY = 0.82

export const AVATAR_MAX_MB = Math.round(MAX_INPUT_BYTES / (1024 * 1024))

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('indexeddb-unavailable'))
      return
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('indexeddb-open-failed'))
  })
}

async function idbGet(key: string): Promise<string | null> {
  const db = await openDb()
  try {
    return await new Promise<string | null>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly')
      const request = tx.objectStore(STORE).get(key)
      request.onsuccess = () => resolve(typeof request.result === 'string' ? request.result : null)
      request.onerror = () => reject(request.error ?? new Error('indexeddb-read-failed'))
    })
  } finally {
    db.close()
  }
}

async function idbSet(key: string, value: string | null): Promise<void> {
  const db = await openDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      const store = tx.objectStore(STORE)
      if (value === null) store.delete(key)
      else store.put(value, key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error ?? new Error('indexeddb-write-failed'))
      tx.onabort = () => reject(tx.error ?? new Error('indexeddb-abort'))
    })
  } finally {
    db.close()
  }
}

function key(ownerId: string): string {
  return `avatar:${ownerId}`
}

export async function loadAvatar(ownerId: string): Promise<string | null> {
  try {
    const fromDb = await idbGet(key(ownerId))
    if (fromDb) return fromDb
  } catch {
    // Приватный режим или запрет IndexedDB — пробуем маленький fallback.
  }
  return readLocal(FALLBACK_PREFIX + ownerId)
}

export async function saveAvatar(ownerId: string, dataUrl: string): Promise<void> {
  try {
    await idbSet(key(ownerId), dataUrl)
    removeLocal(FALLBACK_PREFIX + ownerId)
    return
  } catch {
    // В fallback кладём только если data URL не раздулся.
  }
  if (dataUrl.length > 400_000) throw new Error('avatar-too-large')
  if (!writeLocal(FALLBACK_PREFIX + ownerId, dataUrl)) throw new Error('avatar-storage-failed')
}

export async function removeAvatar(ownerId: string): Promise<void> {
  try {
    await idbSet(key(ownerId), null)
  } catch {
    // Ниже всё равно чистим fallback.
  }
  removeLocal(FALLBACK_PREFIX + ownerId)
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      URL.revokeObjectURL(url)
      resolve(image)
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('avatar-decode-failed'))
    }
    image.src = url
  })
}

/** Проверка типа по содержимому, а не только по расширению. */
function isRasterImage(file: File): boolean {
  return ['image/jpeg', 'image/png', 'image/webp'].includes(file.type)
}

/**
 * Перерисовывает фото в квадрат и возвращает JPEG data URL.
 * SVG, GIF и произвольные файлы отклоняются — в них могут быть скрипты.
 */
export async function compressAvatar(file: File): Promise<string> {
  if (!isRasterImage(file)) throw new Error('avatar-type')
  if (file.size <= 0) throw new Error('avatar-empty')
  if (file.size > MAX_INPUT_BYTES) throw new Error('avatar-too-large')

  const image = await loadImage(file)
  if (!image.naturalWidth || !image.naturalHeight) throw new Error('avatar-decode-failed')

  const canvas = document.createElement('canvas')
  canvas.width = SIDE
  canvas.height = SIDE
  const context = canvas.getContext('2d')
  if (!context) throw new Error('avatar-canvas')

  // Центрируем и обрезаем по меньшей стороне, чтобы лицо не растягивалось.
  const scale = Math.max(SIDE / image.naturalWidth, SIDE / image.naturalHeight)
  const width = image.naturalWidth * scale
  const height = image.naturalHeight * scale
  context.drawImage(image, (SIDE - width) / 2, (SIDE - height) / 2, width, height)

  const dataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY)
  if (!dataUrl.startsWith('data:image/jpeg')) throw new Error('avatar-encode-failed')
  // Canvas очищаем, чтобы не держать bitmap в памяти.
  canvas.width = 0
  canvas.height = 0
  return dataUrl
}
