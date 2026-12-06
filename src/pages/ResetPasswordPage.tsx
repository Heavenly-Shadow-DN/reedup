import { useState } from 'react'
import { PASSWORD_MIN, updateRecoveredPassword } from '../lib/auth'

type Props = {
  /** Вызывается после успешной смены: приложение возвращается в обычный режим. */
  onDone: () => void
}

/**
 * Экран после перехода по письму «Забыли пароль?».
 *
 * Supabase обменивает код из ссылки на сессию, после чего здесь можно задать
 * новый пароль. Старый пароль и ссылка после успешной смены больше не нужны.
 */
export default function ResetPasswordPage({ onDone }: Props) {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  async function submit() {
    setError('')
    if (password !== confirm) {
      setError('Пароли не совпадают.')
      return
    }
    setBusy(true)
    try {
      const result = await updateRecoveredPassword(password)
      if (result.ok) {
        setDone(true)
        setPassword('')
        setConfirm('')
      } else {
        setError(result.error ?? 'Не удалось изменить пароль. Ссылка могла устареть.')
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="app profile-page">
      <div className="card auth-card">
        <h1>Новый пароль</h1>
        <p className="muted">
          Придумайте пароль не короче {PASSWORD_MIN} символов. После сохранения можно
          войти с ним в профиль.
        </p>

        {done ? (
          <>
            <p className="auth-notice" role="status">
              Пароль изменён.
            </p>
            <button type="button" className="btn-solid" onClick={onDone}>
              Перейти в профиль
            </button>
          </>
        ) : (
          <form
            className="auth-form"
            onSubmit={(event) => {
              event.preventDefault()
              void submit()
            }}
          >
            <label htmlFor="new-password">
              Новый пароль
              <input
                id="new-password"
                type="password"
                required
                minLength={PASSWORD_MIN}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="new-password"
                maxLength={200}
                aria-label="Новый пароль"
              />
            </label>
            <label htmlFor="new-password-confirm">
              Повторите пароль
              <input
                id="new-password-confirm"
                type="password"
                required
                minLength={PASSWORD_MIN}
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
                autoComplete="new-password"
                maxLength={200}
                aria-label="Повторите новый пароль"
              />
            </label>

            {error && <p className="auth-error" role="alert">{error}</p>}

            <button type="submit" className="btn-solid" disabled={busy}>
              {busy ? 'Сохраняю…' : 'Сохранить пароль'}
            </button>
          </form>
        )}

        <p className="profile-note">
          Если ссылка уже не действует, запросите новое письмо на странице входа.
        </p>
      </div>
    </main>
  )
}
