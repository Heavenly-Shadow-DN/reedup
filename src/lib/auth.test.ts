import { beforeEach, describe, expect, it } from 'vitest'
import { currentUser, localAuthEnabled, login, logout, passwordProblem, register } from './auth'

const consent = {
  termsVersion: 't',
  privacyVersion: 'p',
  privacyPolicyVersion: 'pp',
  ageConfirmed: true,
}

describe('локальная авторизация', () => {
  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
  })

  it('работает только в режиме разработки', () => {
    expect(localAuthEnabled).toBe(true)
  })

  it('не принимает короткий или простой пароль', async () => {
    expect(passwordProblem('short1')).toMatch(/8/)
    expect(passwordProblem('толькобуквы')).toMatch(/цифру/)
    const result = await register('a@b.co', 'short1', 'Имя', consent)
    expect(result.ok).toBe(false)
  })

  it('требует подтверждения возраста и согласий', async () => {
    const result = await register('a@b.co', 'Пароль123', 'Имя', { ...consent, ageConfirmed: false })
    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/возраст|согласие/i)
  })

  it('хранит PBKDF2-хеш, а не пароль и не base64', async () => {
    const result = await register('user@example.com', 'Пароль123', 'Имя', consent)
    expect(result.ok).toBe(true)
    const raw = localStorage.getItem('reedup.local.accounts.v2') ?? ''
    expect(raw).not.toContain('Пароль123')
    expect(raw).not.toContain('secret')
    const account = JSON.parse(raw)['user@example.com'] as { hash: string; salt: string }
    expect(account.hash).toMatch(/^[0-9a-f]{64}$/)
    expect(account.salt.length).toBeGreaterThan(10)
  })

  it('пускает с кириллическим паролем и создаёт сессию', async () => {
    await register('user@example.com', 'Пароль123', 'Имя', consent)
    expect(await currentUser()).toMatchObject({ email: 'user@example.com' })
    await logout()
    expect(await currentUser()).toBeNull()
    const again = await login('user@example.com', 'Пароль123')
    expect(again.ok).toBe(true)
    expect(await currentUser()).toMatchObject({ email: 'user@example.com' })
  })

  it('не пускает по старой сессии-email и по подменённому userId', async () => {
    localStorage.setItem('reedup-local-session', 'victim@example.com')
    expect(await currentUser()).toBeNull()

    await register('user@example.com', 'Пароль123', 'Имя', consent)
    const record = JSON.parse(localStorage.getItem('reedup.local.session.v2') ?? '{}')
    localStorage.setItem('reedup.local.session.v2', JSON.stringify({ ...record, userId: 'victim' }))
    expect(await currentUser()).toBeNull()
  })

  it('не хранит email в записи сессии', async () => {
    await register('user@example.com', 'Пароль123', 'Имя', consent)
    const record = localStorage.getItem('reedup.local.session.v2') ?? ''
    expect(record).not.toContain('user@example.com')
    expect(record).toContain('tokenHash')
  })

  it('не принимает истёкшую сессию', async () => {
    await register('user@example.com', 'Пароль123', 'Имя', consent)
    const record = JSON.parse(localStorage.getItem('reedup.local.session.v2') ?? '{}')
    localStorage.setItem(
      'reedup.local.session.v2',
      JSON.stringify({ ...record, expiresAt: Date.now() - 1000 }),
    )
    expect(await currentUser()).toBeNull()
    expect(localStorage.getItem('reedup.local.session.v2')).toBeNull()
  })

  it('блокирует перебор после пяти ошибок', async () => {
    await register('lock@example.com', 'Пароль123', 'Имя', consent)
    for (let i = 0; i < 5; i++) await login('lock@example.com', 'Неверный123')
    const blocked = await login('lock@example.com', 'Пароль123')
    expect(blocked.ok).toBe(false)
    expect(blocked.error).toMatch(/Слишком много/)
  }, 20_000)
})
