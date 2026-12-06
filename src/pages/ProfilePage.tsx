import { useEffect, useRef, useState } from 'react'
import {
  login,
  localAuthEnabled,
  logout,
  passwordProblem,
  register,
  requestPasswordReset,
  supabase,
  type AppUser,
} from '../lib/auth'
import { deleteAccountData, exportAccountData } from '../lib/account'
import { CONTACT, MIN_AGE, PRIVACY_POLICY_VERSION, PRIVACY_VERSION, TERMS_VERSION } from '../lib/legal'
import { AVATAR_MAX_MB, compressAvatar, loadAvatar, removeAvatar, saveAvatar } from '../lib/avatar'
import { ProfileStats } from '../components/ProfileStats'
import {
  IconCamera,
  IconDoc,
  IconDownload,
  IconLogout,
  IconShield,
  IconTrash,
} from '../components/Icons'
import type { AppTheme } from '../lib/theme'

export type LegalDoc = 'terms' | 'privacy' | 'privacy-policy'

type Props = {
  user: AppUser | null
  onUserChange: (user: AppUser | null) => void
  onOpenDoc: (doc: LegalDoc) => void
  theme: AppTheme
  onToggleTheme: () => void
  avatarUrl: string | null
  onAvatarChange: (avatar: string | null) => void
}

export default function ProfilePage({
  user,
  onUserChange,
  onOpenDoc,
  theme,
  onToggleTheme,
  avatarUrl,
  onAvatarChange,
}: Props) {
  const [mode, setMode] = useState<'login' | 'register'>('register')
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [consent, setConsent] = useState(false)
  const [ageConfirmed, setAgeConfirmed] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [avatarBusy, setAvatarBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  // Если аватар не успели загрузить в App — подстрахуемся на месте.
  useEffect(() => {
    if (!user || avatarUrl) return
    let alive = true
    loadAvatar(user.id)
      .then((saved) => {
        if (alive && saved) onAvatarChange(saved)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [user, avatarUrl, onAvatarChange])

  async function submit() {
    setError('')
    setNotice('')
    if (mode === 'register') {
      if (!consent) {
        setError('Нужно принять Пользовательское соглашение, согласие на обработку данных и Политику конфиденциальности.')
        return
      }
      if (!ageConfirmed) {
        setError(`Подтвердите, что вам исполнилось ${MIN_AGE} лет.`)
        return
      }
      const problem = passwordProblem(password)
      if (problem) {
        setError(problem)
        return
      }
    }
    setBusy(true)
    try {
      const result = mode === 'register'
        ? await register(email, password, name, {
            termsVersion: TERMS_VERSION,
            privacyVersion: PRIVACY_VERSION,
            privacyPolicyVersion: PRIVACY_POLICY_VERSION,
            ageConfirmed: true,
          })
        : await login(email, password)
      if (!result.ok) {
        setError(result.error ?? 'Неизвестная ошибка.')
        return
      }
      if (result.needsEmailConfirmation) {
        setMode('login')
        setNotice('Аккаунт создан. Подтвердите почту по ссылке из письма, затем войдите.')
        return
      }
      if (result.user) {
        onUserChange(result.user)
        setPassword('')
        setConsent(false)
        setAgeConfirmed(false)
      }
    } finally {
      setBusy(false)
    }
  }

  async function resetPassword() {
    setError('')
    setNotice('')
    setBusy(true)
    try {
      const result = await requestPasswordReset(email)
      if (result.ok) setNotice('Письмо со ссылкой для смены пароля отправлено на указанную почту.')
      else setError(result.error ?? 'Не удалось отправить письмо.')
    } finally {
      setBusy(false)
    }
  }

  async function downloadData() {
    if (!user) return
    setError('')
    setNotice('')
    setBusy(true)
    try {
      await exportAccountData(user)
      setNotice('Файл с данными скачан.')
    } catch {
      setError('Не удалось подготовить файл. Попробуйте ещё раз.')
    } finally {
      setBusy(false)
    }
  }

  async function removeData() {
    if (!user) return
    setError('')
    setNotice('')
    setBusy(true)
    try {
      await deleteAccountData(user)
      onUserChange(null)
      onAvatarChange(null)
      setConfirmDelete(false)
      setNotice(
        supabase
          ? 'Локальные данные удалены. Если серверная учётная запись не удалилась автоматически, напишите на почту поддержки.'
          : 'Профиль и данные на устройстве удалены.',
      )
    } catch {
      setError('Не удалось удалить данные. Попробуйте ещё раз.')
    } finally {
      setBusy(false)
    }
  }

  async function exit() {
    await logout()
    onUserChange(null)
    onAvatarChange(null)
    setEmail('')
    setPassword('')
    setName('')
    setError('')
    setNotice('')
  }

  async function pickAvatar(file: File | null) {
    if (!file || !user) return
    setError('')
    setNotice('')
    setAvatarBusy(true)
    try {
      const dataUrl = await compressAvatar(file)
      await saveAvatar(user.id, dataUrl)
      onAvatarChange(dataUrl)
      setNotice('Фото профиля обновлено.')
    } catch (err) {
      const code = err instanceof Error ? err.message : ''
      if (code === 'avatar-type') setError('Поддерживаются JPEG, PNG и WebP.')
      else if (code === 'avatar-too-large') setError(`Файл больше ${AVATAR_MAX_MB} МБ.`)
      else setError('Не удалось обработать фотографию. Попробуйте другой файл.')
    } finally {
      setAvatarBusy(false)
    }
  }

  async function clearAvatar() {
    if (!user) return
    setAvatarBusy(true)
    setError('')
    try {
      await removeAvatar(user.id)
      onAvatarChange(null)
      setNotice('Фото профиля удалено.')
    } catch {
      setError('Не удалось удалить фотографию.')
    } finally {
      setAvatarBusy(false)
    }
  }

  if (user) {
    const initial = (user.name || user.email)[0]?.toUpperCase() ?? '?'
    return (
      <div className="app profile-page">
        <div className="header">
          <h1>Профиль</h1>
          <p>
            {supabase
              ? 'Аккаунт Supabase. Книги и заметки хранятся на устройстве.'
              : 'Локальный режим разработки: профиль и данные лежат только в этом браузере.'}
          </p>
        </div>

        <div className="card profile-card">
          <div className="profile-row">
            <span className="profile-avatar" aria-hidden={avatarUrl ? undefined : true}>
              {avatarUrl ? <img src={avatarUrl} alt="" /> : initial}
            </span>
            <div className="profile-identity">
              <strong>{user.name || 'Без имени'}</strong>
              <div className="profile-email">{user.email}</div>
              <div className="profile-avatar-actions">
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="visually-hidden"
                  onChange={(event) => {
                    const file = event.target.files?.[0] ?? null
                    event.target.value = ''
                    void pickAvatar(file)
                  }}
                />
                <button
                  type="button"
                  className="btn-ghost btn-small"
                  onClick={() => fileRef.current?.click()}
                  disabled={avatarBusy}
                >
                  <IconCamera size={15} />
                  {avatarBusy ? 'Обработка…' : avatarUrl ? 'Сменить фото' : 'Загрузить фото'}
                </button>
                {avatarUrl && (
                  <button
                    type="button"
                    className="btn-ghost btn-small"
                    onClick={() => void clearAvatar()}
                    disabled={avatarBusy}
                  >
                    Удалить фото
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="profile-theme">
            <span>Тема</span>
            <button type="button" className="theme-toggle" onClick={onToggleTheme} role="switch" aria-checked={theme === 'dark'}>
              <span className={`theme-toggle-knob ${theme === 'dark' ? 'dark' : ''}`} />
              <span className="theme-toggle-label">{theme === 'dark' ? 'Тёмная' : 'Светлая'}</span>
            </button>
          </div>

          {error && <p className="auth-error" role="alert">{error}</p>}
          {notice && <p className="auth-notice" role="status">{notice}</p>}

          <div className="profile-actions">
            <button type="button" className="btn-ghost" onClick={() => void downloadData()} disabled={busy}>
              <IconDownload size={16} />
              Скачать мои данные
            </button>
          </div>

          {!confirmDelete ? (
            <button
              type="button"
              className="btn-ghost profile-logout"
              onClick={() => {
                setConfirmDelete(true)
                setNotice('')
                setError('')
              }}
            >
              <IconTrash size={16} />
              Удалить данные на устройстве
            </button>
          ) : (
            <div className="profile-confirm" role="alertdialog" aria-label="Подтверждение удаления">
              <p>
                Книги, цитаты, история упражнений, фото профиля и локальный профиль будут удалены
                без возможности восстановления.
                {supabase ? ` Серверная учётная запись удаляется через защищённую функцию; если она недоступна — по письму на ${CONTACT}.` : ''}
              </p>
              <div className="profile-confirm-actions">
                <button type="button" className="btn-ghost" onClick={() => setConfirmDelete(false)} disabled={busy}>
                  Отмена
                </button>
                <button type="button" className="btn-solid" onClick={() => void removeData()} disabled={busy}>
                  {busy ? 'Удаляю…' : 'Удалить'}
                </button>
              </div>
            </div>
          )}

          <button type="button" className="btn-ghost profile-logout" onClick={() => void exit()}>
            <IconLogout size={16} />
            Выйти
          </button>
        </div>

        <ProfileStats ownerId={user.id} />

        <div className="card profile-docs">
          <h2>Документы</h2>
          <button type="button" className="doc-link" onClick={() => onOpenDoc('terms')}>
            <IconDoc size={17} />
            <span>Пользовательское соглашение</span>
            <span className="doc-version">{TERMS_VERSION}</span>
          </button>
          <button type="button" className="doc-link" onClick={() => onOpenDoc('privacy')}>
            <IconShield size={17} />
            <span>Согласие на обработку персональных данных</span>
            <span className="doc-version">{PRIVACY_VERSION}</span>
          </button>
          <button type="button" className="doc-link" onClick={() => onOpenDoc('privacy-policy')}>
            <IconDoc size={17} />
            <span>Политика конфиденциальности</span>
            <span className="doc-version">{PRIVACY_POLICY_VERSION}</span>
          </button>
        </div>

        <p className="profile-note">
          Продолжая, вы подтверждаете, что ознакомились с{' '}
          <button type="button" className="link" onClick={() => onOpenDoc('privacy-policy')}>
            Политикой конфиденциальности
          </button>{' '}
          (редакция {PRIVACY_POLICY_VERSION}).
        </p>
      </div>
    )
  }

  return (
    <div className="app profile-page">
      <div className="header">
        <h1>Профиль</h1>
        <p>
          {localAuthEnabled
            ? 'Локальный режим разработки: профиль хранится в этом браузере.'
            : 'Войдите или создайте аккаунт. Книги, цитаты и история остаются на устройстве.'}
        </p>
      </div>
      <div className="card profile-card">
        <div className="auth-tabs">
          <button
            type="button"
            className={mode === 'register' ? 'active' : ''}
            onClick={() => { setMode('register'); setError(''); setNotice('') }}
          >
            Регистрация
          </button>
          <button
            type="button"
            className={mode === 'login' ? 'active' : ''}
            onClick={() => { setMode('login'); setError(''); setNotice('') }}
          >
            Вход
          </button>
        </div>

        <form
          className="auth-form"
          onSubmit={(event) => {
            event.preventDefault()
            void submit()
          }}
        >
          {mode === 'register' && (
            <label htmlFor="profile-name">
              Имя
              <input
                id="profile-name"
                type="text"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Как к вам обращаться"
                autoComplete="name"
                maxLength={80}
                aria-label="Имя"
              />
            </label>
          )}
          <label htmlFor="profile-email">
            Почта
            <input
              id="profile-email"
              type="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              autoComplete="email"
              maxLength={254}
              aria-label="Почта"
            />
          </label>
          <label htmlFor="profile-password">
            Пароль
            <input
              id="profile-password"
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Не короче 8 символов, буквы и цифры"
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              maxLength={200}
              aria-label="Пароль"
            />
          </label>

          {mode === 'register' && (
            <div className="consent-block">
              <label className="consent-item">
                <input
                  id="consent-terms"
                  type="checkbox"
                  required
                  checked={consent}
                  onChange={(event) => setConsent(event.target.checked)}
                  aria-label="Принимаю Пользовательское соглашение, согласие на обработку данных и Политику конфиденциальности"
                />
                <span>
                  Я принимаю условия{' '}
                  <button type="button" className="link" onClick={() => onOpenDoc('terms')}>
                    Пользовательского соглашения
                  </button>{' '}
                  (редакция {TERMS_VERSION}), даю{' '}
                  <button type="button" className="link" onClick={() => onOpenDoc('privacy')}>
                    согласие на обработку персональных данных
                  </button>{' '}
                  и ознакомился с{' '}
                  <button type="button" className="link" onClick={() => onOpenDoc('privacy-policy')}>
                    Политикой конфиденциальности
                  </button>{' '}
                  (редакция {PRIVACY_POLICY_VERSION}).
                </span>
              </label>
              <label className="consent-item">
                <input
                  id="consent-age"
                  type="checkbox"
                  required
                  checked={ageConfirmed}
                  onChange={(event) => setAgeConfirmed(event.target.checked)}
                  aria-label="Мне исполнилось 14 лет, при необходимости согласие дал законный представитель"
                />
                <span>
                  Мне исполнилось {MIN_AGE} лет; если мне меньше 18, согласие на обработку данных дано
                  законным представителем.
                </span>
              </label>
            </div>
          )}

          {error && <p className="auth-error" role="alert">{error}</p>}
          {notice && <p className="auth-notice" role="status">{notice}</p>}

          <button type="submit" className="btn-solid" disabled={busy}>
            {busy ? 'Подождите…' : mode === 'register' ? 'Зарегистрироваться' : 'Войти'}
          </button>

          {mode === 'login' && (
            <button type="button" className="link auth-reset" onClick={() => void resetPassword()} disabled={busy}>
              Забыли пароль?
            </button>
          )}
        </form>
      </div>

      <p className="profile-note">
        {localAuthEnabled
          ? 'Локальные профили предназначены для разработки. В продакшене вход идёт через Supabase.'
          : 'Пароль хранится только в виде хеша на сервере Supabase. Данные книг остаются на устройстве.'}
      </p>
    </div>
  )
}
