/**
 * Авторизация.
 *
 * Продакшен: Supabase Auth. Сессия хранится в защищённом хранилище оболочки
 * (Keychain/Keystore через плагин SecureStorage), а на вебе — в sessionStorage,
 * чтобы токен не лежал в localStorage бессрочно.
 *
 * Разработка без Supabase: локальный режим. Пароль хранится как PBKDF2-хеш
 * с солью, сессия — случайный токен с ограниченным сроком. Это удобство для
 * разработки, а не граница безопасности: любой, у кого есть доступ к профилю
 * браузера, может изменить локальные данные. В продакшене локальный режим
 * выключен, а сборка без Supabase показывает экран ошибки конфигурации.
 */
import { createClient } from '@supabase/supabase-js'
import {
  PBKDF2_ITERATIONS,
  fromBase64Url,
  pbkdf2Hex,
  randomBytes,
  sha256Hex,
  timingSafeEqualHex,
  toBase64Url,
} from './crypto'
import {
  readLocal,
  readSession,
  removeLocal,
  removeSession,
  writeLocal,
  writeSession,
} from './safeStorage'

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/** Публичные параметры проекта: anon-ключ по определению не является секретом. */
export const supabaseUrl = SUPABASE_URL ?? ''
export const supabaseAnonKey = SUPABASE_KEY ?? ''

interface SecureStoragePlugin {
  get(options: { key: string }): Promise<{ value?: string | null }>
  set(options: { key: string; value: string }): Promise<void>
  remove(options: { key: string }): Promise<void>
}

function nativeSecureStorage(): SecureStoragePlugin | null {
  const capacitor = (
    globalThis as {
      Capacitor?: {
        isNativePlatform?: () => boolean
        Plugins?: Record<string, unknown>
      }
    }
  ).Capacitor
  if (!capacitor?.isNativePlatform?.()) return null
  return (capacitor.Plugins?.SecureStorage as SecureStoragePlugin | undefined) ?? null
}

/** Адаптер хранилища Supabase: Keychain/Keystore в оболочке, sessionStorage в вебе. */
const authStorage = {
  async getItem(key: string): Promise<string | null> {
    const native = nativeSecureStorage()
    if (native) {
      try {
        const result = await native.get({ key })
        return result?.value ?? null
      } catch {
        return null
      }
    }
    return readSession(key)
  },
  async setItem(key: string, value: string): Promise<void> {
    const native = nativeSecureStorage()
    if (native) {
      try {
        await native.set({ key, value })
        return
      } catch {
        // Падение плагина не должно ломать вход: ниже сработает веб-хранилище.
      }
    }
    writeSession(key, value)
  },
  async removeItem(key: string): Promise<void> {
    const native = nativeSecureStorage()
    if (native) {
      try {
        await native.remove({ key })
      } catch {
        // Игнорируем: ниже всё равно чистим веб-хранилище.
      }
    }
    removeSession(key)
  },
}

export const supabase = SUPABASE_URL && SUPABASE_KEY
  ? createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: {
        storage: authStorage,
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'pkce',
      },
    })
  : null

/** Локальный режим — только для разработки. */
export const localAuthEnabled = !supabase && import.meta.env.DEV
/** Приложение настроено: есть Supabase или это dev-сборка. */
export const authConfigured = Boolean(supabase) || import.meta.env.DEV

export interface AppUser {
  id: string
  email: string
  name?: string
}

export interface AuthResult {
  ok: boolean
  user?: AppUser
  error?: string
  /** Supabase отправил письмо подтверждения — сессии ещё нет. */
  needsEmailConfirmation?: boolean
}

export interface RegisterConsent {
  termsVersion: string
  privacyVersion: string
  privacyPolicyVersion: string
  ageConfirmed: boolean
}

export const PASSWORD_MIN = 8

export function passwordProblem(password: string): string | null {
  if (password.length < PASSWORD_MIN) return `Пароль должен быть не короче ${PASSWORD_MIN} символов.`
  if (!/[A-Za-zА-Яа-яЁё]/.test(password)) return 'Добавьте в пароль хотя бы одну букву.'
  if (!/\d/.test(password)) return 'Добавьте в пароль хотя бы одну цифру.'
  return null
}

export function emailProblem(email: string): string | null {
  const clean = email.trim()
  if (!clean) return 'Укажите почту.'
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean)) return 'Укажите корректную почту.'
  return null
}

/* ---------- Локальный режим ---------- */

interface ConsentRecord {
  termsVersion: string
  termsAt: number
  privacyVersion: string
  privacyAt: number
  privacyPolicyVersion?: string
  privacyPolicyAt?: number
  ageConfirmed: boolean
}

interface LocalAccount {
  id: string
  email: string
  name: string
  salt?: string
  hash?: string
  iterations?: number
  createdAt: number
  consent?: ConsentRecord
}

interface LocalSessionRecord {
  userId: string
  tokenHash: string
  createdAt: number
  expiresAt: number
  lastSeenAt: number
}

interface ThrottleEntry {
  fails: number
  firstAt: number
  until: number
}

const ACCOUNTS_KEY = 'reedup.local.accounts.v2'
const SESSION_KEY = 'reedup.local.session.v2'
const TOKEN_KEY = 'reedup.local.token.v2'
const THROTTLE_KEY = 'reedup.local.throttle.v2'
const LEGACY_USERS = 'reedup-local-users'
const LEGACY_SESSION = 'reedup-local-session'
const SESSION_TTL = 30 * 24 * 60 * 60 * 1000
const IDLE_TTL = 7 * 24 * 60 * 60 * 1000
const MAX_FAILS = 5
const FAIL_WINDOW = 10 * 60 * 1000
const LOCK_TIME = 5 * 60 * 1000

function legacySessionCleanup(): void {
  // Старые «сессия» (email) и аккаунты (base64-пароль) больше не принимаются:
  // вход по одному email — это подмена сессии, а base64 — не хеш.
  removeLocal(LEGACY_SESSION)
  removeLocal(LEGACY_USERS)
}

function readJson<T>(key: string): T | null {
  const raw = readLocal(key)
  if (!raw) return null
  try {
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

function normalizeAccount(email: string, raw: Partial<LocalAccount>): LocalAccount {
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : `legacy-${email}`,
    email,
    name: typeof raw.name === 'string' ? raw.name : '',
    salt: typeof raw.salt === 'string' ? raw.salt : undefined,
    hash: typeof raw.hash === 'string' ? raw.hash : undefined,
    iterations: typeof raw.iterations === 'number' ? raw.iterations : undefined,
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : Date.now(),
    consent: raw.consent,
  }
}

function readAccounts(): Record<string, LocalAccount> {
  const accounts: Record<string, LocalAccount> = {}
  legacySessionCleanup()
  const stored = readJson<Record<string, LocalAccount>>(ACCOUNTS_KEY)
  if (stored && typeof stored === 'object') {
    for (const [email, value] of Object.entries(stored)) {
      if (value && typeof value === 'object') accounts[email] = normalizeAccount(email, value)
    }
  }
  return accounts
}

function writeAccounts(accounts: Record<string, LocalAccount>): boolean {
  return writeLocal(ACCOUNTS_KEY, JSON.stringify(accounts))
}

function findAccountById(accounts: Record<string, LocalAccount>, id: string): LocalAccount | null {
  for (const account of Object.values(accounts)) if (account.id === id) return account
  return null
}

function readSessionRecord(): LocalSessionRecord | null {
  const record = readJson<LocalSessionRecord>(SESSION_KEY)
  if (!record || typeof record.userId !== 'string' || typeof record.tokenHash !== 'string') return null
  return record
}

function writeSessionRecord(record: LocalSessionRecord): void {
  writeLocal(SESSION_KEY, JSON.stringify(record))
}

function clearLocalSession(): void {
  removeLocal(SESSION_KEY)
  removeSession(TOKEN_KEY)
}

async function createLocalSession(userId: string): Promise<void> {
  const token = toBase64Url(randomBytes(32))
  const tokenHash = await sha256Hex(token)
  const now = Date.now()
  writeSessionRecord({
    userId,
    tokenHash,
    createdAt: now,
    expiresAt: now + SESSION_TTL,
    lastSeenAt: now,
  })
  writeSession(TOKEN_KEY, token)
}

function notifyAuthChange(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('reedup-auth-changed'))
}

/* ---------- Троттлинг локального входа ---------- */

function readThrottle(): Record<string, ThrottleEntry> {
  return readJson<Record<string, ThrottleEntry>>(THROTTLE_KEY) ?? {}
}

function throttleRemaining(email: string): number {
  const entry = readThrottle()[email]
  if (!entry || !entry.until) return 0
  return Math.max(0, entry.until - Date.now())
}

function noteFailure(email: string): void {
  const all = readThrottle()
  const now = Date.now()
  const entry = all[email] && now - all[email].firstAt < FAIL_WINDOW
    ? all[email]
    : { fails: 0, firstAt: now, until: 0 }
  entry.fails += 1
  if (entry.fails >= MAX_FAILS) {
    entry.until = now + LOCK_TIME
    entry.fails = 0
    entry.firstAt = now
  }
  all[email] = entry
  writeLocal(THROTTLE_KEY, JSON.stringify(all))
}

function clearThrottle(email: string): void {
  const all = readThrottle()
  if (!all[email]) return
  delete all[email]
  writeLocal(THROTTLE_KEY, JSON.stringify(all))
}

/* ---------- Ошибки Supabase ---------- */

function errorText(message: string): string {
  if (/already registered/i.test(message)) return 'Пользователь с такой почтой уже зарегистрирован.'
  if (/invalid login credentials/i.test(message)) return 'Неверная почта или пароль.'
  if (/password.*at least|password.*short/i.test(message)) {
    return `Пароль должен быть не короче ${PASSWORD_MIN} символов.`
  }
  if (/valid email|invalid email/i.test(message)) return 'Укажите корректную почту.'
  if (/rate limit|too many/i.test(message)) return 'Слишком много попыток. Подождите немного.'
  if (/email not confirmed/i.test(message)) return 'Подтвердите почту по ссылке из письма.'
  return 'Не удалось выполнить запрос. Попробуйте ещё раз.'
}

function supabaseUser(user: {
  id: string
  email?: string | null
  user_metadata?: Record<string, unknown>
}): AppUser {
  const meta = user.user_metadata as { name?: string } | undefined
  return { id: user.id, email: user.email ?? '', name: meta?.name }
}

/* ---------- Публичное API ---------- */

export async function register(
  email: string,
  password: string,
  name: string,
  consent: RegisterConsent,
): Promise<AuthResult> {
  const clean = email.trim().toLowerCase()
  const emailError = emailProblem(clean)
  if (emailError) return { ok: false, error: emailError }
  const passError = passwordProblem(password)
  if (passError) return { ok: false, error: passError }
  if (!consent.ageConfirmed || !consent.termsVersion || !consent.privacyVersion || !consent.privacyPolicyVersion) {
    return { ok: false, error: 'Нужно подтвердить возраст и принять документы.' }
  }

  if (supabase) {
    const now = new Date().toISOString()
    const { data, error } = await supabase.auth.signUp({
      email: clean,
      password,
      options: {
        data: {
          name: name.trim().slice(0, 80),
          consent_terms_version: consent.termsVersion,
          consent_terms_at: now,
          consent_privacy_version: consent.privacyVersion,
          consent_privacy_at: now,
          consent_privacy_policy_version: consent.privacyPolicyVersion,
          consent_privacy_policy_at: now,
          consent_age_confirmed: true,
        },
      },
    })
    if (error) return { ok: false, error: errorText(error.message) }
    if (!data.session) return { ok: true, needsEmailConfirmation: true }
    return { ok: true, user: data.user ? supabaseUser(data.user) : undefined }
  }

  if (!localAuthEnabled) {
    return { ok: false, error: 'Сервис авторизации не настроен. Обратитесь к разработчику.' }
  }

  const accounts = readAccounts()
  if (accounts[clean]) {
    return { ok: false, error: 'Пользователь с такой почтой уже зарегистрирован.' }
  }
  try {
    const salt = randomBytes(16)
    const hash = await pbkdf2Hex(password, salt, PBKDF2_ITERATIONS)
    const now = Date.now()
    const account: LocalAccount = {
      id: `local-${toBase64Url(randomBytes(12))}`,
      email: clean,
      name: name.trim().slice(0, 80) || clean,
      salt: toBase64Url(salt),
      hash,
      iterations: PBKDF2_ITERATIONS,
      createdAt: now,
      consent: {
        termsVersion: consent.termsVersion,
        termsAt: now,
        privacyVersion: consent.privacyVersion,
        privacyAt: now,
        privacyPolicyVersion: consent.privacyPolicyVersion,
        privacyPolicyAt: now,
        ageConfirmed: true,
      },
    }
    accounts[clean] = account
    if (!writeAccounts(accounts)) {
      return { ok: false, error: 'Не удалось сохранить профиль: хранилище недоступно.' }
    }
    await createLocalSession(account.id)
    notifyAuthChange()
    return { ok: true, user: { id: account.id, email: account.email, name: account.name } }
  } catch {
    return { ok: false, error: 'Не удалось создать профиль: браузер не поддерживает шифрование.' }
  }
}

export async function login(email: string, password: string): Promise<AuthResult> {
  const clean = email.trim().toLowerCase()
  if (!clean || !password) return { ok: false, error: 'Укажите почту и пароль.' }

  if (supabase) {
    const { data, error } = await supabase.auth.signInWithPassword({ email: clean, password })
    if (error) return { ok: false, error: errorText(error.message) }
    return { ok: true, user: data.user ? supabaseUser(data.user) : undefined }
  }

  if (!localAuthEnabled) {
    return { ok: false, error: 'Сервис авторизации не настроен. Обратитесь к разработчику.' }
  }

  const lockLeft = throttleRemaining(clean)
  if (lockLeft > 0) {
    const minutes = Math.ceil(lockLeft / 60_000)
    return { ok: false, error: `Слишком много попыток. Повторите через ${minutes} мин.` }
  }

  const accounts = readAccounts()
  const account = accounts[clean]
  if (!account || !account.salt || !account.hash) {
    // Выполняем такую же работу, как для существующего пользователя, чтобы по
    // времени ответа нельзя было определить, зарегистрирована ли почта.
    try {
      await pbkdf2Hex(password, randomBytes(16), PBKDF2_ITERATIONS)
    } catch {
      // Недоступный WebCrypto всё равно не даст войти — сообщение ниже.
    }
    noteFailure(clean)
    return { ok: false, error: 'Неверная почта или пароль.' }
  }

  try {
    const salt = fromBase64Url(account.salt)
    const hash = await pbkdf2Hex(password, salt, account.iterations ?? PBKDF2_ITERATIONS)
    if (!timingSafeEqualHex(hash, account.hash)) {
      noteFailure(clean)
      return { ok: false, error: 'Неверная почта или пароль.' }
    }
    clearThrottle(clean)
    await createLocalSession(account.id)
    notifyAuthChange()
    return { ok: true, user: { id: account.id, email: account.email, name: account.name } }
  } catch {
    return { ok: false, error: 'Не удалось проверить пароль: браузер не поддерживает шифрование.' }
  }
}

export async function logout(): Promise<void> {
  if (supabase) await supabase.auth.signOut()
  clearLocalSession()
  notifyAuthChange()
}

/** Текущая сессия: Supabase или локальная с проверкой токена и срока. */
export async function currentUser(): Promise<AppUser | null> {
  if (supabase) {
    const { data } = await supabase.auth.getSession()
    return data.session?.user ? supabaseUser(data.session.user) : null
  }

  legacySessionCleanup()
  const record = readSessionRecord()
  const token = readSession(TOKEN_KEY)
  if (!record || !token) return null

  const now = Date.now()
  if (now > record.expiresAt || now - record.lastSeenAt > IDLE_TTL) {
    clearLocalSession()
    return null
  }

  const tokenHash = await sha256Hex(token)
  if (!timingSafeEqualHex(tokenHash, record.tokenHash)) {
    clearLocalSession()
    return null
  }

  const account = findAccountById(readAccounts(), record.userId)
  if (!account) {
    clearLocalSession()
    return null
  }

  if (now - record.lastSeenAt > 60_000) {
    writeSessionRecord({ ...record, lastSeenAt: now })
  }
  return { id: account.id, email: account.email, name: account.name }
}

/** Подписка на вход/выход. Возвращает функцию отписки. */
export function onAuthChange(callback: (user: AppUser | null) => void): () => void {
  const handler = () => {
    void currentUser().then(callback)
  }
  if (typeof window !== 'undefined') window.addEventListener('reedup-auth-changed', handler)

  const subscription = supabase?.auth.onAuthStateChange((_event, session) => {
    callback(session?.user ? supabaseUser(session.user) : null)
  })

  return () => {
    if (typeof window !== 'undefined') window.removeEventListener('reedup-auth-changed', handler)
    subscription?.data.subscription.unsubscribe()
  }
}

export async function requestPasswordReset(email: string): Promise<AuthResult> {
  const clean = email.trim().toLowerCase()
  const problem = emailProblem(clean)
  if (problem) return { ok: false, error: problem }

  if (supabase) {
    // Метка reset=1 нужна, чтобы после перехода по письму показать экран
    // нового пароля, а не просто открыть главную.
    const redirect = new URL(window.location.origin)
    redirect.searchParams.set('reset', '1')
    const { error } = await supabase.auth.resetPasswordForEmail(clean, {
      redirectTo: redirect.toString(),
    })
    if (error) return { ok: false, error: errorText(error.message) }
    return { ok: true }
  }

  return {
    ok: false,
    error: 'В локальном режиме пароль не восстанавливается. Удалите данные профиля и зарегистрируйтесь заново.',
  }
}

/** Ссылка из письма ведёт на `?reset=1`; флаг снимаем до того, как Supabase очистит URL. */
export const passwordRecoveryRedirect =
  typeof window !== 'undefined' &&
  (new URLSearchParams(window.location.search).get('reset') === '1' ||
    new URLSearchParams(window.location.search).get('type') === 'recovery' ||
    window.location.hash.includes('type=recovery'))

export function clearPasswordRecoveryRedirect(): void {
  if (typeof window === 'undefined') return
  const url = new URL(window.location.href)
  url.searchParams.delete('reset')
  url.searchParams.delete('type')
  url.searchParams.delete('code')
  url.hash = ''
  window.history.replaceState({}, '', `${url.pathname}${url.search}`)
}

/** Завершает восстановление: меняет пароль текущей сессии из письма. */
export async function updateRecoveredPassword(password: string): Promise<AuthResult> {
  const problem = passwordProblem(password)
  if (problem) return { ok: false, error: problem }
  if (!supabase) {
    return { ok: false, error: 'В локальном режиме пароль не восстанавливается.' }
  }
  const { error } = await supabase.auth.updateUser({ password })
  if (error) return { ok: false, error: errorText(error.message) }
  return { ok: true }
}

/** Удаление локального аккаунта (в Supabase аккаунт удаляется на сервере). */
export async function deleteLocalAccount(userId: string): Promise<boolean> {
  if (supabase) return false
  const accounts = readAccounts()
  let removed = false
  for (const [email, account] of Object.entries(accounts)) {
    if (account.id === userId) {
      delete accounts[email]
      removed = true
    }
  }
  if (removed) writeAccounts(accounts)
  const record = readSessionRecord()
  if (record?.userId === userId) clearLocalSession()
  notifyAuthChange()
  return removed
}

/**
 * Удаление серверной учётной записи через Edge Function `delete-account`.
 * Service-ключ остаётся на сервере: клиент не может удалять пользователей
 * напрямую из Supabase Auth.
 */
export async function deleteServerAccount(): Promise<boolean> {
  if (!supabase) return false
  try {
    const { error } = await supabase.functions.invoke('delete-account', { method: 'POST' })
    return !error
  } catch {
    return false
  }
}


