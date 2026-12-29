import { createContext, useContext } from 'react'
import { getLocale, t, type Locale, type Messages } from '@shared/i18n'

export type ThemeKind = 'dark' | 'light'

/**
 * What the shared components need from the app that mounts them, given through `UiHostProvider`. Fields that change
 * at runtime (`locale`, `themeKind`) make the host a new object: its consumers re-render, while `useT()` only follows
 * the language.
 */
export interface UiHost {
  /** `process.platform` naming (`darwin`, `win32`, `linux`): picks the shortcut labels. */
  platform: string
  locale: Locale
  themeKind: ThemeKind
  /** `false` when the text could not be copied (the host reports the failure to the user). */
  copyText(text: string): Promise<boolean>
  /** Opens an `http(s)` URL outside the app. */
  openExternal(url: string): void
}

function browserPlatform(): string {
  if (typeof navigator === 'undefined') return 'linux'
  if (/Mac|iPhone|iPad/i.test(navigator.userAgent)) return 'darwin'
  return /Win/i.test(navigator.userAgent) ? 'win32' : 'linux'
}

/** Host backed by plain browser APIs: what a web app (and the tests) get without providing their own. */
export function browserUiHost(): UiHost {
  return {
    platform: browserPlatform(),
    locale: getLocale(),
    themeKind: 'dark',
    copyText: async (text) => {
      try {
        await navigator.clipboard.writeText(text)
        return true
      } catch {
        return false
      }
    },
    openExternal: (url) => {
      window.open(url, '_blank', 'noopener,noreferrer')
    }
  }
}

export const UiHostContext = createContext<UiHost>(browserUiHost())

/** The host's language on its own: a theme switch does not re-render every translated component. */
export const UiLocaleContext = createContext<Locale>(getLocale())

export function useUiHost(): UiHost {
  return useContext(UiHostContext)
}

/** Messages of the current language; the component re-renders when the host announces another one. */
export function useT(): Messages {
  useContext(UiLocaleContext)
  return t()
}
