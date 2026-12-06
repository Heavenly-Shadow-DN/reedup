/**
 * Безопасные обёртки над localStorage/sessionStorage.
 * В приватном режиме и при переполнении хранилище бросает исключения —
 * приложение должно продолжать работать, а не падать на первом чтении.
 */

function local(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}

function session(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage
  } catch {
    return null
  }
}

export function readLocal(key: string): string | null {
  try {
    return local()?.getItem(key) ?? null
  } catch {
    return null
  }
}

export function writeLocal(key: string, value: string): boolean {
  try {
    const storage = local()
    if (!storage) return false
    storage.setItem(key, value)
    return true
  } catch {
    return false
  }
}

export function removeLocal(key: string): void {
  try {
    local()?.removeItem(key)
  } catch {
    // Хранилище недоступно — удалять нечего.
  }
}

export function readSession(key: string): string | null {
  try {
    return session()?.getItem(key) ?? null
  } catch {
    return null
  }
}

export function writeSession(key: string, value: string): boolean {
  try {
    const storage = session()
    if (!storage) return false
    storage.setItem(key, value)
    return true
  } catch {
    return false
  }
}

export function removeSession(key: string): void {
  try {
    session()?.removeItem(key)
  } catch {
    // Хранилище недоступно — удалять нечего.
  }
}
