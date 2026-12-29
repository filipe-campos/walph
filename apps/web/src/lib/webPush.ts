/** The VAPID public key (base64url) as the bytes `pushManager.subscribe` wants. */
export function urlBase64ToUint8Array(value: string): Uint8Array<ArrayBuffer> {
  const padded = value + '='.repeat((4 - (value.length % 4)) % 4)
  const binary = atob(padded.replace(/-/g, '+').replace(/_/g, '/'))
  const bytes = new Uint8Array(new ArrayBuffer(binary.length))
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

export type PushSupport = 'supported' | 'needsInstall' | 'unsupported'

interface PushEnvironment {
  serviceWorker: boolean
  pushManager: boolean
  notification: boolean
  userAgent: string
  standalone: boolean
}

/** iOS only offers Web Push to a web app added to the Home Screen: there the settings explain it. */
export function pushSupport(env: PushEnvironment): PushSupport {
  if (env.serviceWorker && env.pushManager && env.notification) return 'supported'
  const apple = /iPhone|iPad|iPod/.test(env.userAgent)
  return apple && !env.standalone ? 'needsInstall' : 'unsupported'
}

/** The subscription as the relay stores it, or `null` when the browser did not give the keys. */
export function subscriptionBody(
  json: PushSubscriptionJSON
): { endpoint: string; keys: { p256dh: string; auth: string } } | null {
  const { endpoint, keys } = json
  const p256dh = keys?.p256dh
  const auth = keys?.auth
  return endpoint && p256dh && auth ? { endpoint, keys: { p256dh, auth } } : null
}

/** The tag the relay gives the notifications of a conversation: the page closes them by it. */
export const conversationTag = (desktopId: string, workspaceId: string, conversationId: string): string =>
  `${desktopId}:${workspaceId}:${conversationId}`
