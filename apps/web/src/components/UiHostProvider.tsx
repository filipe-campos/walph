import { useMemo, type ReactNode } from 'react'
import { UiHostProvider as SharedUiHostProvider } from '@ui/UiHostProvider'
import { webUiHost } from '../hosts'
import { useStore } from '../store'

/** Gives the shared UI its host; it changes only with the language or the theme. */
export function UiHostProvider({ children }: { children: ReactNode }) {
  const locale = useStore((s) => s.locale)
  const themeKind = useStore((s) => s.themeKind)
  const ui = useMemo(() => webUiHost(locale, themeKind), [locale, themeKind])
  return <SharedUiHostProvider host={ui}>{children}</SharedUiHostProvider>
}
