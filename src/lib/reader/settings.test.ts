import { beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, loadReaderSettings, saveReaderSettings } from './settings'

describe('настройки читалки', () => {
  beforeEach(() => localStorage.clear())

  it('возвращает значения по умолчанию', () => {
    expect(loadReaderSettings()).toEqual(DEFAULT_SETTINGS)
  })

  it('подменённые значения не ломают экран чтения', () => {
    localStorage.setItem(
      'reedup.reader.settings.v1',
      JSON.stringify({
        theme: 'constructor',
        font: 'toString',
        orientation: 'diagonal',
        fontSize: 999,
        pad: -50,
        lineHeight: 'высокий',
        navMode: 'both',
        hyphenation: false,
      }),
    )
    const settings = loadReaderSettings()
    expect(settings.theme).toBe(DEFAULT_SETTINGS.theme)
    expect(settings.font).toBe(DEFAULT_SETTINGS.font)
    expect(settings.orientation).toBe(DEFAULT_SETTINGS.orientation)
    expect(settings.fontSize).toBe(30)
    expect(settings.pad).toBe(12)
    expect(settings.lineHeight).toBe(13)
    expect(settings.navMode).toBe('tap')
    expect(settings.hyphenation).toBe(false)
  })

  it('сохраняет допустимые значения', () => {
    saveReaderSettings({ ...DEFAULT_SETTINGS, theme: 'black', fontSize: 22 })
    expect(loadReaderSettings().theme).toBe('black')
    expect(loadReaderSettings().fontSize).toBe(22)
  })
})
