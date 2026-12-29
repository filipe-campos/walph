import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getLocale, setLocale, t } from '@shared/i18n'
import { setLanguage, setTheme, startPreferences } from './preferencesActions'
import { get } from './store'
import { resetStore, stubMatchMedia } from './test/helpers'

let stop: () => void

beforeEach(() => {
  resetStore()
  localStorage.clear()
  document.head.innerHTML = '<meta name="theme-color" content="#0a090f">'
  delete document.documentElement.dataset.theme
  stubMatchMedia()
  stop = startPreferences()
})
afterEach(() => {
  stop()
  setLocale('pt-BR')
  resetStore()
})

describe('language', () => {
  it('applies a chosen language to the catalog, the page and the store, and remembers it', () => {
    setLanguage('en')
    expect(getLocale()).toBe('en')
    expect(t().common.close).toBe('Close')
    expect(document.documentElement.lang).toBe('en')
    expect(get().locale).toBe('en')
    expect(localStorage.getItem('walph.web.language')).toBe('en')
  })

  it('follows the browser languages on "system"', () => {
    Object.defineProperty(navigator, 'languages', { value: ['es-419', 'en'], configurable: true })
    setLanguage('system')
    expect(get().locale).toBe('es')
  })
})

describe('theme', () => {
  it('marks the light theme on the page and in the browser chrome color', () => {
    setTheme('light')
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe('#e8e6f0')
    expect(get().themeKind).toBe('light')
    setTheme('dark')
    expect(document.documentElement.dataset.theme).toBeUndefined()
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe('#0a090f')
  })

  it('follows the system while it is the choice', () => {
    stubMatchMedia({ '(prefers-color-scheme: light)': true })
    setTheme('system')
    expect(get().themeKind).toBe('light')
  })
})
