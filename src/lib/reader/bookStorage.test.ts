import { beforeEach, describe, expect, it } from 'vitest'
import {
  listBooks,
  loadBook,
  removeBook,
  resetReaderDbForTests,
  saveBook,
  type StoredBook,
} from './bookStorage'
import { resetDeviceKeyCache } from '../crypto'

const paragraph = (text: string) => ({ text, segments: [{ text }] })

function makeBook(ownerId: string, id = 'book-1'): StoredBook {
  return {
    id,
    ownerId,
    title: 'Секретная книга',
    author: 'Автор',
    addedAt: 1,
    chapters: [{ title: 'Глава', paragraphs: [paragraph('Первый абзац.')] }],
    location: { chapter: 0, paragraph: 0, page: 0 },
    progress: 0.5,
    highlights: [],
  }
}

function openReaderDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('reedup-reader')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function readRaw(store: string): Promise<unknown[]> {
  return openReaderDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(store, 'readonly')
        const request = tx.objectStore(store).getAll()
        tx.oncomplete = () => {
          db.close()
          resolve(request.result as unknown[])
        }
        tx.onerror = () => reject(tx.error)
      }),
  )
}

describe('хранилище книг', () => {
  beforeEach(async () => {
    await resetReaderDbForTests()
    resetDeviceKeyCache()
  })

  it('шифрует книгу: в IndexedDB нет названия и текста', async () => {
    await saveBook(makeBook('user-1'))
    const raw = JSON.stringify(await readRaw('books'))
    expect(raw).not.toContain('Секретная книга')
    expect(raw).not.toContain('Первый абзац')
  })

  it('разделяет книги по владельцу', async () => {
    await saveBook(makeBook('user-1'))
    expect((await listBooks('user-1')).map((b) => b.title)).toEqual(['Секретная книга'])
    expect(await listBooks('user-2')).toEqual([])
    expect(await loadBook('book-1', 'user-2')).toBeNull()
    expect((await loadBook('book-1', 'user-1'))?.chapters[0].paragraphs[0].text).toBe('Первый абзац.')
  })

  it('не удаляет чужую книгу', async () => {
    await saveBook(makeBook('user-1'))
    await removeBook('book-1', 'user-2')
    expect(await listBooks('user-1')).toHaveLength(1)
    await removeBook('book-1', 'user-1')
    expect(await listBooks('user-1')).toEqual([])
  })

  it('не перезаписывает контент при сохранении прогресса', async () => {
    await saveBook(makeBook('user-1'))
    const before = await readRaw('content')
    await saveBook({ ...makeBook('user-1'), progress: 0.9 })
    const after = await readRaw('content')
    expect(after).toEqual(before)
    expect((await loadBook('book-1', 'user-1'))?.progress).toBe(0.9)
  })

  it('читает и шифрует старые незашифрованные записи', async () => {
    const db = await openReaderDb()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('books', 'readwrite')
      tx.objectStore('books').put(makeBook('guest', 'legacy-1'), 'legacy-1')
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()

    expect((await listBooks('guest')).map((b) => b.id)).toEqual(['legacy-1'])
    const loaded = await loadBook('legacy-1', 'guest')
    expect(loaded?.title).toBe('Секретная книга')

    await saveBook({ ...makeBook('guest', 'legacy-1'), highlights: [] })
    const raw = JSON.stringify(await readRaw('books'))
    expect(raw).not.toContain('Секретная книга')
  })
})
