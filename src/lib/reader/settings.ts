import { readLocal, writeLocal } from '../safeStorage'

export type ReaderTheme = 'white' | 'cream' | 'gray' | 'black'
export type ReaderFont = 'sans' | 'serif' | 'mono'
export type ReaderNav = 'tap' | 'swipe'
export type ReaderOrientation = 'auto' | 'portrait' | 'landscape'

export interface ReaderSettings {
  fontSize: number
  font: ReaderFont
  pad: number
  lineHeight: number
  theme: ReaderTheme
  orientation: ReaderOrientation
  hyphenation: boolean
  navMode: ReaderNav
}

export const FONT_SIZE_MIN = 15
export const FONT_SIZE_MAX = 30
export const PAD_MIN = 12
export const PAD_MAX = 96
export const LINE_HEIGHT_MIN = 13 // ÷10
export const LINE_HEIGHT_MAX = 22 // ÷10

export const DEFAULT_SETTINGS: ReaderSettings = {
  fontSize: 19,
  font: 'sans',
  pad: 32,
  lineHeight: 16,
  theme: 'cream',
  orientation: 'auto',
  hyphenation: true,
  navMode: 'tap',
}

const SETTINGS_KEY = 'reedup.reader.settings.v1'

const THEMES: readonly ReaderTheme[] = ['white', 'cream', 'gray', 'black']
const FONTS: readonly ReaderFont[] = ['sans', 'serif', 'mono']
const ORIENTATIONS: readonly ReaderOrientation[] = ['auto', 'portrait', 'landscape']

function pickEnum<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback
}

export function loadReaderSettings(): ReaderSettings {
  const raw = readLocal(SETTINGS_KEY)
  if (!raw) return { ...DEFAULT_SETTINGS }
  try {
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) return { ...DEFAULT_SETTINGS }
    const merged = { ...DEFAULT_SETTINGS, ...(parsed as Partial<ReaderSettings>) }
    // Значения из старых версий или подменённого хранилища приводим к допустимым.
    merged.fontSize = clamp(merged.fontSize, FONT_SIZE_MIN, FONT_SIZE_MAX)
    merged.pad = clamp(merged.pad, PAD_MIN, PAD_MAX)
    merged.lineHeight = clamp(merged.lineHeight, LINE_HEIGHT_MIN, LINE_HEIGHT_MAX)
    merged.theme = pickEnum(merged.theme, THEMES, DEFAULT_SETTINGS.theme)
    merged.font = pickEnum(merged.font, FONTS, DEFAULT_SETTINGS.font)
    merged.orientation = pickEnum(merged.orientation, ORIENTATIONS, DEFAULT_SETTINGS.orientation)
    merged.navMode = merged.navMode === 'swipe' ? 'swipe' : 'tap'
    merged.hyphenation = merged.hyphenation !== false
    return merged
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function saveReaderSettings(settings: ReaderSettings): void {
  writeLocal(SETTINGS_KEY, JSON.stringify(settings))
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, value))
}
