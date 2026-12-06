/** Тема интерфейса: светлая / тёмная (монохром). Хранится в localStorage. */
import { readLocal, writeLocal } from './safeStorage'

export type AppTheme = 'light' | 'dark'

const KEY = 'reedup-theme'

export function loadTheme(): AppTheme {
  return readLocal(KEY) === 'dark' ? 'dark' : 'light'
}

export function applyTheme(theme: AppTheme): void {
  if (typeof document === 'undefined') return
  document.documentElement.dataset.theme = theme
}

export function saveTheme(theme: AppTheme): void {
  writeLocal(KEY, theme)
  applyTheme(theme)
}
