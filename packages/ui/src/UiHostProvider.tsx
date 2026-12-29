import type { ReactNode } from 'react'
import { UiHostContext, UiLocaleContext, type UiHost } from './host'

/** Gives the shared components their host; mount it once, above everything that uses `@ui`. */
export function UiHostProvider({ host, children }: { host: UiHost; children: ReactNode }) {
  return (
    <UiHostContext.Provider value={host}>
      <UiLocaleContext.Provider value={host.locale}>{children}</UiLocaleContext.Provider>
    </UiHostContext.Provider>
  )
}
