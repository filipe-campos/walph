// Service worker of the web app: Web Push notifications and the app shell cache.
// A notification click focuses a window and posts it `{ type: 'navigate', url: string }`: the page routes inside the
// app instead of reloading.
import {
  CACHE_NAME,
  cacheFirst,
  classifyRequest,
  extractAssetUrls,
  networkFirstShell,
  pruneAssets,
  SHELL_URL
} from './cache'
import { notificationOptions, notificationUrl, parsePushPayload, pickClientToFocus, type WindowInfo } from './push'

declare const self: ServiceWorkerGlobalScope

interface OpenWindow extends WindowInfo {
  client: WindowClient
}

async function openWindows(): Promise<OpenWindow[]> {
  const clients = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) as WindowClient[]
  return clients.map((client) => ({
    client,
    url: client.url,
    focused: client.focused,
    visible: client.visibilityState === 'visible'
  }))
}

// A failure here only means the first offline start has nothing cached: the next online navigation fills it.
async function precacheShell(): Promise<void> {
  try {
    const cache = await caches.open(CACHE_NAME)
    const response = await fetch(new Request(SHELL_URL, { cache: 'reload' }))
    if (response.status !== 200) return
    await cache.put(SHELL_URL, response.clone())
    const assets = extractAssetUrls(await response.text())
    await Promise.all(assets.map((url) => cache.add(url).catch(() => undefined)))
  } catch {
    // offline install
  }
}

async function dropOldCaches(): Promise<void> {
  const names = await caches.keys()
  await Promise.all(names.filter((name) => name !== CACHE_NAME).map((name) => caches.delete(name)))
  await self.clients.claim()
}

// Housekeeping: a failure only leaves some files cached a while longer.
async function prune(cache: Cache): Promise<void> {
  await pruneAssets(cache).catch(() => undefined)
}

function pushData(event: PushEvent): unknown {
  try {
    return event.data?.json()
  } catch {
    return null
  }
}

// Every push shows a notification: a push that shows nothing makes the browser show a generic one (or revoke the
// subscription). The relay already skips a device whose page is watching, and the page closes what it supersedes.
async function handlePush(event: PushEvent): Promise<void> {
  const payload = parsePushPayload(pushData(event))
  if (!payload) return
  await self.registration.showNotification(payload.title, notificationOptions(payload))
}

async function openPage(data: unknown): Promise<void> {
  const url = notificationUrl(data)
  const target = pickClientToFocus(url, await openWindows())
  if (!target) {
    await self.clients.openWindow(url)
    return
  }
  await target.client.focus().catch(() => undefined)
  target.client.postMessage({ type: 'navigate', url })
}

self.addEventListener('install', (event) => {
  event.waitUntil(Promise.all([self.skipWaiting(), precacheShell()]))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(Promise.all([dropOldCaches(), caches.open(CACHE_NAME).then(prune)]))
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  const kind = classifyRequest(request, self.location.origin)
  if (kind === 'bypass') return
  event.respondWith(
    caches.open(CACHE_NAME).then((cache) =>
      kind === 'navigate'
        ? networkFirstShell(
            request,
            (r) => fetch(r),
            cache,
            () => event.waitUntil(prune(cache))
          )
        : cacheFirst(request, (r) => fetch(r), cache)
    )
  )
})

self.addEventListener('push', (event) => {
  event.waitUntil(handlePush(event))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(openPage(event.notification.data))
})
