// Startup of the web app, called once by `main.tsx`: preferences, router and listeners first, then the question that
// decides everything else: is this browser paired?
import { setHighlightTheme } from '@ui/lib/codeHighlight'
import { tokenHighlightTheme } from '@ui/lib/codeTokens'
import { startConnection } from './connectionActions'
import { startDraftFlush } from './drafts'
import { startPreferences } from './preferencesActions'
import { refreshNotifications, startNotificationReactions } from './pushActions'
import { currentDevice } from './remote/http'
import { startReadReactions } from './readReactions'
import { startRouter, startRouteGuards } from './routerActions'
import { set } from './store'
import { startServiceWorkerMessages, startVisibility } from './visibilityActions'
import { startViewport } from './viewport'

/** The pairing state of this browser; shown as an error screen with a retry when the relay cannot be reached. */
export async function loadSession(): Promise<void> {
  set({ boot: 'booting' })
  try {
    const device = await currentDevice()
    if (device === null) {
      set({ boot: 'unpaired', device: null })
      return
    }
    set({ boot: 'ready', device })
    startConnection()
    void refreshNotifications()
  } catch {
    set({ boot: 'error' })
  }
}

export function bootstrap(): void {
  setHighlightTheme(tokenHighlightTheme)
  startPreferences()
  startRouter()
  startRouteGuards()
  startVisibility()
  startServiceWorkerMessages()
  startViewport()
  startReadReactions()
  startDraftFlush()
  startNotificationReactions()
  void loadSession()
}
