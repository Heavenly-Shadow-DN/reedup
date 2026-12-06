/** Экспорт и удаление данных пользователя. */
import { deleteLocalAccount, deleteServerAccount, logout, type AppUser } from './auth'
import { exportOwnerBooks, wipeOwnerBooks } from './reader/bookStorage'
import { loadPyramidAttempts, clearPyramidAttempts } from './pyramid/storage'
import { loadAttempts, clearAttempts } from './schulte/storage'
import { loadReaderSettings } from './reader/settings'
import { loadMeasureAttempts, clearMeasureAttempts } from './reading/measureStorage'
import { loadAvatar, removeAvatar } from './avatar'

export interface AccountExport {
  app: 'Reedup'
  version: 2
  exportedAt: string
  user: { id: string; email: string; name?: string }
  books: Awaited<ReturnType<typeof exportOwnerBooks>>
  pyramid: ReturnType<typeof loadPyramidAttempts>
  schulte: ReturnType<typeof loadAttempts>
  measure: ReturnType<typeof loadMeasureAttempts>
  readerSettings: ReturnType<typeof loadReaderSettings>
  avatar: string | null
}

export async function buildAccountExport(user: AppUser): Promise<AccountExport> {
  return {
    app: 'Reedup',
    version: 2,
    exportedAt: new Date().toISOString(),
    user: { id: user.id, email: user.email, name: user.name },
    books: await exportOwnerBooks(user.id),
    pyramid: loadPyramidAttempts(user.id),
    schulte: loadAttempts(user.id),
    measure: loadMeasureAttempts(user.id),
    readerSettings: loadReaderSettings(),
    avatar: await loadAvatar(user.id),
  }
}

function downloadJson(filename: string, value: unknown): void {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.rel = 'noopener'
  document.body.appendChild(link)
  link.click()
  link.remove()
  // Даём браузеру начать скачивание, затем освобождаем ссылку.
  window.setTimeout(() => URL.revokeObjectURL(url), 2000)
}

export async function exportAccountData(user: AppUser): Promise<void> {
  const data = await buildAccountExport(user)
  const stamp = new Date().toISOString().slice(0, 10)
  downloadJson(`reedup-${stamp}.json`, data)
}

/**
 * Удаляет данные на устройстве и локальный аккаунт.
 * Серверную учётную запись Supabase удаляет оператор по письму — в приложении
 * нет service-ключа, поэтому клиент не может удалить пользователя из Auth.
 */
export async function deleteAccountData(user: AppUser): Promise<void> {
  // Сначала сервер: если функция недоступна, локальные данные всё равно
  // удаляем, а пользователь увидит подсказку написать в поддержку.
  if (user.id && !user.id.startsWith('local-')) await deleteServerAccount()
  await wipeOwnerBooks(user.id)
  clearPyramidAttempts(user.id)
  clearAttempts(user.id)
  clearMeasureAttempts(user.id)
  await removeAvatar(user.id)
  await deleteLocalAccount(user.id)
  await logout()
}
