import { navigateTarget } from './lib/swMessage'
import { refreshConnection } from './connectionActions'
import { resumeWatches, suspendWatches } from './conversationSync'
import { navigate } from './routerActions'
import { set } from './store'
import { parseRoute } from './lib/route'

/**
 * Tracks whether the tab is in the foreground. Coming back wakes the connection and follows the conversations on
 * screen again; going away stops following them, because the relay only pushes notifications to a device that is not
 * watching.
 */
export function startVisibility(): () => void {
  const onVisibility = (): void => {
    const visible = document.visibilityState !== 'hidden'
    set({ visible })
    if (visible) {
      refreshConnection()
      resumeWatches()
    } else suspendWatches()
  }
  document.addEventListener('visibilitychange', onVisibility)
  addEventListener('online', refreshConnection)
  return () => {
    document.removeEventListener('visibilitychange', onVisibility)
    removeEventListener('online', refreshConnection)
  }
}

/** A tapped notification asks the open page to show its session without reloading. */
export function startServiceWorkerMessages(): () => void {
  if (!('serviceWorker' in navigator)) return () => undefined
  const onMessage = (event: MessageEvent<unknown>): void => {
    const url = navigateTarget(event.data)
    if (!url) return
    const target = new URL(url, location.origin)
    navigate(parseRoute(target.pathname, target.hash))
  }
  navigator.serviceWorker.addEventListener('message', onMessage)
  return () => navigator.serviceWorker.removeEventListener('message', onMessage)
}
