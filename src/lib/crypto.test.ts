import { describe, expect, it } from 'vitest'
import {
  fromBase64Url,
  openBytes,
  openJson,
  pbkdf2Hex,
  resetDeviceKeyCache,
  sealBytes,
  sealJson,
  toBase64Url,
} from './crypto'

describe('криптография', () => {
  it('кодирует и декодирует base64url', () => {
    const bytes = new Uint8Array([0, 1, 254, 255, 13])
    expect([...fromBase64Url(toBase64Url(bytes))]).toEqual([...bytes])
  })

  it('PBKDF2 зависит от соли', async () => {
    const salt = new Uint8Array(16).fill(7)
    const a = await pbkdf2Hex('Пароль123', salt, 1000)
    const b = await pbkdf2Hex('Пароль123', salt, 1000)
    const c = await pbkdf2Hex('Пароль123', new Uint8Array(16).fill(8), 1000)
    expect(a).toBe(b)
    expect(a).not.toBe(c)
    expect(a).toMatch(/^[0-9a-f]{64}$/)
  })

  it('шифрует и расшифровывает JSON', async () => {
    resetDeviceKeyCache()
    const sealed = await sealJson({ title: 'Секретная книга', n: 1 })
    expect(JSON.stringify(sealed)).not.toContain('Секретная')
    expect(await openJson(sealed)).toEqual({ title: 'Секретная книга', n: 1 })
  })

  it('шифрует байты и возвращает Blob с MIME', async () => {
    const bytes = new TextEncoder().encode('картинка')
    const sealed = await sealBytes(bytes, 'image/png')
    const blob = await openBytes(sealed)
    expect(blob.type).toBe('image/png')
    expect(await blob.text()).toBe('картинка')
  })
})
