import { resolveLocale, setLocale, type LanguageSetting } from '@shared/i18n'
import { STORAGE_KEYS, themeKindOf, THEME_COLORS, write, type ThemeSetting } from './lib/preferences'
import { get, set } from './store'

const LIGHT_QUERY = '(prefers-color-scheme: light)'

/** Puts the chosen language and theme on the page (`lang`, `data-theme`, browser chrome color) and in the store. */
function applyPreferences(): void {
  const { language, theme } = get()
  const locale = resolveLocale(language, navigator.languages)
  const themeKind = themeKindOf(theme, matchMedia(LIGHT_QUERY).matches)
  setLocale(locale)
  const root = document.documentElement
  root.lang = locale
  if (themeKind === 'light') root.dataset.theme = 'light'
  else delete root.dataset.theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLORS[themeKind])
  set({ locale, themeKind })
}

export function setLanguage(language: LanguageSetting): void {
  write(localStorage, STORAGE_KEYS.language, language)
  set({ language })
  applyPreferences()
}

export function setTheme(theme: ThemeSetting): void {
  write(localStorage, STORAGE_KEYS.theme, theme)
  set({ theme })
  applyPreferences()
}

/** Whether each message carries the open file and selection of the computer's editor. */
export function setAutoContext(autoContext: boolean): void {
  write(localStorage, STORAGE_KEYS.autoContext, autoContext ? '1' : '0')
  set({ autoContext })
}

export function startPreferences(): () => void {
  applyPreferences()
  // The "system" theme follows the operating system while the app is open.
  const query = matchMedia(LIGHT_QUERY)
  query.addEventListener('change', applyPreferences)
  return () => query.removeEventListener('change', applyPreferences)
}
