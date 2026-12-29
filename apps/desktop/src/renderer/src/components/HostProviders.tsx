import { useMemo, type ReactNode } from 'react'
import { ClaudeHostContext } from '@ui/claude/claudeHost'
import { UiHostProvider } from '@ui/UiHostProvider'
import { desktopClaudeHost, desktopUiHost } from '../hosts'
import { selectThemeName, useStore } from '../store'
import { findTheme } from '../themes'

/** Gives the shared UI (`@ui/*`) its hosts; they change only with the language, the theme, the folder or the setting. */
export function HostProviders({ children }: { children: ReactNode }) {
  const locale = useStore((s) => s.locale)
  const themeKind = useStore((s) => findTheme(selectThemeName(s)).kind)
  const root = useStore((s) => s.root)
  const allowBypass = useStore((s) => s.settings['claude.allowBypassPermissions'])
  const ui = useMemo(() => desktopUiHost(locale, themeKind), [locale, themeKind])
  const claude = useMemo(() => desktopClaudeHost(root, allowBypass), [root, allowBypass])
  return (
    <UiHostProvider host={ui}>
      <ClaudeHostContext.Provider value={claude}>{children}</ClaudeHostContext.Provider>
    </UiHostProvider>
  )
}
