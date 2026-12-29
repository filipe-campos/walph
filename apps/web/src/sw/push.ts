// Decisions of the push and notification events, kept free of service worker globals so they run in unit tests.

export interface WindowInfo {
  url: string
  focused: boolean
  visible: boolean
}

// The `PushPayload` of packages/shared/src/remote/types.ts, copied: the worker is a self-contained classic script and
// its TypeScript project does not see `@shared`.
interface PushPayload {
  tag: string
  title: string
  body: string
  url: string
}

// `renotify` is part of the standard but missing from the TypeScript WebWorker lib.
export type PushNotificationOptions = NotificationOptions & { renotify: boolean }

const ICON = '/icon-192.png'
const NOWHERE = 'http://sw.invalid'

const isString = (v: unknown): v is string => typeof v === 'string'

/** An in-app path: `//host` and `/\host` would leave the origin. */
const isAppPath = (v: unknown): v is string => isString(v) && /^\/(?![/\\])/.test(v)

/** What the relay sent, or `null` for anything that is not a well formed `PushPayload`. */
export function parsePushPayload(data: unknown): PushPayload | null {
  if (typeof data !== 'object' || data === null) return null
  const { tag, title, body, url } = data as Record<string, unknown>
  if (!isString(tag) || tag === '' || !isString(title) || !isString(body) || !isAppPath(url)) return null
  return { tag, title, body, url }
}

/** The page a notification opens: the `url` stored in its data, or the home page. */
export function notificationUrl(data: unknown): string {
  const url = typeof data === 'object' && data !== null ? (data as Record<string, unknown>).url : undefined
  return isAppPath(url) ? url : '/'
}

const pathOf = (url: string): string => new URL(url, NOWHERE).pathname

export function notificationOptions(payload: PushPayload): PushNotificationOptions {
  return { body: payload.body, tag: payload.tag, data: { url: payload.url }, renotify: true, icon: ICON, badge: ICON }
}

/** The window a click should bring forward: one already on the page, else the one the user is looking at, else any. */
export function pickClientToFocus<T extends WindowInfo>(url: string, clients: readonly T[]): T | null {
  const path = pathOf(url)
  return (
    clients.find((c) => pathOf(c.url) === path) ?? clients.find((c) => c.focused || c.visible) ?? clients[0] ?? null
  )
}
