/**
 * Криптография для локального режима и шифрования данных на устройстве.
 *
 * Пароли: PBKDF2-SHA-256 с солью (не обратимое кодирование).
 * Данные читалки: AES-GCM ключом устройства, который лежит в IndexedDB.
 * Ключ не защищает от скрипта на том же origin, но защищает данные при
 * просмотре профиля браузера, копировании файлов и резервных копиях.
 */

const encoder = new TextEncoder()

/** PBKDF2: 210 000 итераций — компромисс между стойкостью и задержкой входа. */
export const PBKDF2_ITERATIONS = 210_000

export function cryptoAvailable(): boolean {
  return typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.subtle !== 'undefined'
}

export function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length)
  crypto.getRandomValues(bytes)
  return bytes
}

export function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i])
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function fromBase64Url(value: string): Uint8Array {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/')
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4)
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

export function toHex(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0')
  return out
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value))
  return toHex(new Uint8Array(digest))
}

export async function pbkdf2Hex(
  password: string,
  salt: Uint8Array,
  iterations: number = PBKDF2_ITERATIONS,
): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ])
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' },
    key,
    256,
  )
  return toHex(new Uint8Array(bits))
}

/** Сравнение хешей без раннего выхода по времени. */
export function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

/* ---------- Шифрование данных на устройстве ---------- */

const KEY_DB = 'reedup-keys'
const KEY_DB_VERSION = 1
const KEY_STORE = 'keys'
const DEVICE_KEY_ID = 'device-aes-gcm'

let cachedKey: CryptoKey | null = null

export interface Sealed {
  v: 2
  iv: Uint8Array
  data: ArrayBuffer
}

export interface SealedBytes extends Sealed {
  mime: string
}

function openKeyDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('indexeddb-unavailable'))
      return
    }
    const request = indexedDB.open(KEY_DB, KEY_DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(KEY_STORE)) db.createObjectStore(KEY_STORE)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('indexeddb-open-failed'))
  })
}

function idbGet<T>(db: IDBDatabase, store: string, key: string): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readonly')
    const request = tx.objectStore(store).get(key)
    request.onsuccess = () => resolve(request.result as T | undefined)
    request.onerror = () => reject(request.error ?? new Error('indexeddb-read-failed'))
  })
}

function idbPut(db: IDBDatabase, store: string, value: unknown, key: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite')
    tx.objectStore(store).put(value, key)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('indexeddb-write-failed'))
  })
}

async function loadOrCreateKeyBytes(): Promise<Uint8Array> {
  const db = await openKeyDb()
  try {
    const existing = await idbGet<Uint8Array>(db, KEY_STORE, DEVICE_KEY_ID)
    if (existing instanceof Uint8Array && existing.length === 32) return existing
    const created = randomBytes(32)
    await idbPut(db, KEY_STORE, created, DEVICE_KEY_ID)
    return created
  } finally {
    db.close()
  }
}

async function getDeviceKey(): Promise<CryptoKey> {
  if (cachedKey) return cachedKey
  if (!cryptoAvailable()) throw new Error('crypto-unavailable')
  const bytes = await loadOrCreateKeyBytes()
  cachedKey = await crypto.subtle.importKey('raw', bytes as BufferSource, { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ])
  return cachedKey
}

export async function sealJson(value: unknown): Promise<Sealed> {
  const key = await getDeviceKey()
  const iv = randomBytes(12)
  const plain = encoder.encode(JSON.stringify(value))
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain)
  return { v: 2, iv, data }
}

export async function openJson<T>(sealed: Sealed): Promise<T> {
  const key = await getDeviceKey()
  const { iv, data } = normalizeSealed(sealed)
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data)
  return JSON.parse(new TextDecoder().decode(plain)) as T
}

export async function sealBytes(bytes: Uint8Array, mime: string): Promise<SealedBytes> {
  const key = await getDeviceKey()
  const iv = randomBytes(12)
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes as BufferSource)
  return { v: 2, iv, data, mime }
}

export async function openBytes(sealed: SealedBytes): Promise<Blob> {
  const key = await getDeviceKey()
  const { iv, data } = normalizeSealed(sealed)
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data)
  return new Blob([plain], { type: sealed.mime })
}

/** Копирует IV и шифротекст в текущий realm: IndexedDB может вернуть объекты из другого. */
function normalizeSealed(sealed: Sealed): { iv: Uint8Array; data: ArrayBuffer } {
  const iv = sealed.iv instanceof Uint8Array ? new Uint8Array(sealed.iv) : new Uint8Array(sealed.iv)
  const data = sealed.data instanceof ArrayBuffer
    ? sealed.data.slice(0)
    : new Uint8Array(sealed.data as unknown as ArrayBufferLike).slice().buffer
  return { iv, data }
}

/** Сброс кеша ключа (нужно тестам и полному удалению данных). */
export function resetDeviceKeyCache(): void {
  cachedKey = null
}
