// What the user picked on this device (language, theme) and its storage. The theme key is also read by
// `public/themeBoot.js` before the first paint: keep both in sync.
import { isLocale, type LanguageSetting } from '@shared/i18n'
import type { ThemeKind } from '@ui/host'

export type ThemeSetting = 'system' | 'dark' | 'light'

export const STORAGE_KEYS = {
  language: 'walph.web.language',
  theme: 'walph.web.theme',
  notifyPromptDismissed: 'walph.web.notifyPromptDismissed',
  autoContext: 'walph.web.autoContext',
  drafts: 'walph.web.drafts',
  sentHistory: 'walph.web.sentHistory'
} as const

type ReadableStorage = Pick<Storage, 'getItem'>
type WritableStorage = Pick<Storage, 'setItem'>

export function parseLanguage(value: string | null): LanguageSetting {
  return isLocale(value) ? value : 'system'
}

export function parseTheme(value: string | null): ThemeSetting {
  return value === 'dark' || value === 'light' ? value : 'system'
}

function read(storage: ReadableStorage, key: string): string | null {
  try {
    return storage.getItem(key)
  } catch {
    return null
  }
}

export function write(storage: WritableStorage, key: string, value: string): void {
  try {
    storage.setItem(key, value)
  } catch {
    // Private mode or a full quota: the choice just does not survive a reload.
  }
}

export const readLanguage = (storage: ReadableStorage): LanguageSetting =>
  parseLanguage(read(storage, STORAGE_KEYS.language))

export const readTheme = (storage: ReadableStorage): ThemeSetting => parseTheme(read(storage, STORAGE_KEYS.theme))

export const readFlag = (storage: ReadableStorage, key: string): boolean => read(storage, key) === '1'

export function themeKindOf(theme: ThemeSetting, systemPrefersLight: boolean): ThemeKind {
  if (theme === 'system') return systemPrefersLight ? 'light' : 'dark'
  return theme
}

/** `<meta name="theme-color">` values: the page background of each theme (`--bg-000`). */
export const THEME_COLORS: Readonly<Record<ThemeKind, string>> = { dark: '#0a090f', light: '#e8e6f0' }
