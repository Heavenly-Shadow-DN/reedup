import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import HomePage from './pages/HomePage'
import MeasurePage from './pages/MeasurePage'
import PyramidPage from './pages/PyramidPage'
import ReaderPage from './pages/ReaderPage'
import SchultePage from './pages/SchultePage'
import ProfilePage from './pages/ProfilePage'
import ResetPasswordPage from './pages/ResetPasswordPage'
import { PrivacyPage, PrivacyPolicyPage, TermsPage } from './pages/LegalPage'
import {
  clearPasswordRecoveryRedirect,
  currentUser,
  onAuthChange,
  passwordRecoveryRedirect,
  supabase,
  type AppUser,
} from './lib/auth'
import { loadAvatar } from './lib/avatar'
import { applyTheme, loadTheme, saveTheme, type AppTheme } from './lib/theme'
import { IconGear, IconUser } from './components/Icons'

type View =
  | 'home'
  | 'pyramid'
  | 'schulte'
  | 'measure'
  | 'reader'
  | 'profile'
  | 'terms'
  | 'privacy'
  | 'privacy-policy'

export default function App() {
  const [view, setView] = useState<View>('home')
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [user, setUser] = useState<AppUser | null>(null)
  const [theme, setTheme] = useState<AppTheme>(loadTheme)
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null)
  /** Книга из каталога, которую читалка должна открыть после загрузки списка. */
  const [readerTarget, setReaderTarget] = useState<string | null>(null)
  /** Переход по ссылке из письма «Забыли пароль?». */
  const [recoveryActive, setRecoveryActive] = useState(passwordRecoveryRedirect)

  useEffect(() => {
    applyTheme(loadTheme())
    void currentUser().then(setUser)
    const unsubscribe = onAuthChange(setUser)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void currentUser().then(setUser)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      unsubscribe()
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  // Аватар хранится отдельно от аккаунта: обновляем его при смене пользователя.
  useEffect(() => {
    if (!user) {
      setAvatarUrl(null)
      return
    }
    let alive = true
    loadAvatar(user.id)
      .then((saved) => {
        if (alive) setAvatarUrl(saved)
      })
      .catch(() => {
        if (alive) setAvatarUrl(null)
      })
    return () => {
      alive = false
    }
  }, [user?.id])

  // Скрываем содержимое при уходе приложения в фон: помогает от превью в
  // переключателе задач. В нативной оболочке дополнительно нужен privacy-screen.
  useEffect(() => {
    const root = document.documentElement
    const onVisibility = () => root.classList.toggle('privacy-blur', document.visibilityState === 'hidden')
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      root.classList.remove('privacy-blur')
    }
  }, [])

  if (recoveryActive) {
    return (
      <ResetPasswordPage
        onDone={() => {
          clearPasswordRecoveryRedirect()
          setRecoveryActive(false)
          setView('profile')
        }}
      />
    )
  }

  const nav: Array<{ id: View; label: string; icon: ReactNode }> = [
    { id: 'home', label: 'Главная', icon: null },
    { id: 'pyramid', label: 'Пирамида', icon: null },
    { id: 'schulte', label: 'Шульте', icon: null },
    { id: 'measure', label: 'Замер', icon: null },
    { id: 'reader', label: 'Читалка', icon: null },
  ]

  const ownerId = user?.id ?? 'guest'
  const initial = user ? (user.name || user.email)[0]?.toUpperCase() ?? '?' : null

  function go(next: View) {
    setView(next)
    setDrawerOpen(false)
    // Цель из каталога одноразовая: при обычном переходе в читалку не мешает.
    if (next !== 'reader') setReaderTarget(null)
  }

  function toggleTheme() {
    const next: AppTheme = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    saveTheme(next)
  }

  function openCatalogBook(bookId: string) {
    setReaderTarget(bookId)
    setView('reader')
    setDrawerOpen(false)
  }

  return (
    <div className="shell">
      <header className="topbar">
        <button type="button" className="brand brand-button" onClick={() => go('home')}>
          Reedup
        </button>

        <nav className="nav" aria-label="Разделы">
          {nav.map((item) => (
            <button
              key={item.id}
              type="button"
              className={view === item.id ? 'active' : ''}
              onClick={() => go(item.id)}
              aria-current={view === item.id ? 'page' : undefined}
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </nav>

        <div className="topbar-actions">
          <button
            type="button"
            className={`round-btn profile-btn ${view === 'profile' ? 'active' : ''}`}
            aria-label={user ? `Профиль: ${user.name || user.email}` : 'Войти в профиль'}
            title={user ? user.name || user.email : 'Профиль'}
            onClick={() => go('profile')}
          >
            {avatarUrl ? (
              <img src={avatarUrl} alt="" />
            ) : initial ? (
              <span aria-hidden="true">{initial}</span>
            ) : (
              <IconUser size={18} />
            )}
          </button>
          <button
            type="button"
            className="round-btn"
            aria-label="Настройки"
            title="Настройки"
            aria-expanded={drawerOpen}
            onClick={() => setDrawerOpen(true)}
          >
            <IconGear size={18} />
          </button>
          <button
            type="button"
            className="burger"
            aria-label="Меню"
            aria-expanded={drawerOpen}
            onClick={() => setDrawerOpen(true)}
          >
            <span /><span /><span />
          </button>
        </div>
      </header>

      {view === 'home' && <HomePage ownerId={ownerId} onOpenBook={openCatalogBook} />}
      {view === 'pyramid' && <PyramidPage ownerId={ownerId} />}
      {view === 'schulte' && <SchultePage ownerId={ownerId} />}
      {view === 'measure' && <MeasurePage ownerId={ownerId} />}
      {view === 'reader' && (
        <ReaderPage
          ownerId={ownerId}
          initialBookId={readerTarget}
          onTargetConsumed={() => setReaderTarget(null)}
        />
      )}
      {view === 'profile' && (
        <ProfilePage
          user={user}
          onUserChange={setUser}
          onOpenDoc={go}
          theme={theme}
          onToggleTheme={toggleTheme}
          avatarUrl={avatarUrl}
          onAvatarChange={setAvatarUrl}
        />
      )}
      {view === 'terms' && <TermsPage />}
      {view === 'privacy' && <PrivacyPage />}
      {view === 'privacy-policy' && <PrivacyPolicyPage />}

      {drawerOpen && (
        <>
          <div className="drawer-backdrop" onClick={() => setDrawerOpen(false)} />
          <aside className="drawer" role="dialog" aria-label="Настройки и меню" aria-modal="true">
            <div className="drawer-head">
              <span className="brand">Reedup</span>
              <button
                type="button"
                className="drawer-close"
                aria-label="Закрыть меню"
                onClick={() => setDrawerOpen(false)}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>

            <nav className="drawer-nav" aria-label="Разделы">
              {nav.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={view === item.id ? 'active' : ''}
                  onClick={() => go(item.id)}
                >
                  {item.icon}
                  {item.label}
                </button>
              ))}
            </nav>

            <div className="drawer-sep" />

            <button
              type="button"
              className={`drawer-nav-item ${view === 'profile' ? 'active' : ''}`}
              onClick={() => go('profile')}
            >
              Профиль
              {user && (
                <span className="drawer-badge">
                  {avatarUrl ? <img src={avatarUrl} alt="" /> : initial}
                </span>
              )}
            </button>

            <div className="drawer-nav-item drawer-theme">
              <span>Тема</span>
              <button type="button" className="theme-toggle" onClick={toggleTheme} role="switch" aria-checked={theme === 'dark'}>
                <span className={`theme-toggle-knob ${theme === 'dark' ? 'dark' : ''}`} />
                <span className="theme-toggle-label">{theme === 'dark' ? 'Тёмная' : 'Светлая'}</span>
              </button>
            </div>

            <div className="drawer-sep" />

            <button
              type="button"
              className={`drawer-nav-item small ${view === 'terms' ? 'active' : ''}`}
              onClick={() => go('terms')}
            >
              Пользовательское соглашение
            </button>
            <button
              type="button"
              className={`drawer-nav-item small ${view === 'privacy' ? 'active' : ''}`}
              onClick={() => go('privacy')}
            >
              Согласие на обработку данных
            </button>
            <button
              type="button"
              className={`drawer-nav-item small ${view === 'privacy-policy' ? 'active' : ''}`}
              onClick={() => go('privacy-policy')}
            >
              Политика конфиденциальности
            </button>

            <div className="drawer-foot">
              Reedup v0.1.0{supabase ? '' : ' · локальный режим'}
            </div>
          </aside>
        </>
      )}
    </div>
  )
}
