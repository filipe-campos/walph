// Request routing and the two cache strategies of the app shell, with `fetch` and the cache injected so they run in
// unit tests.

export const CACHE_NAME = 'walph-shell-v1'
export const SHELL_URL = '/'

export type RequestKind = 'navigate' | 'asset' | 'bypass'

export interface RequestDescription {
  url: string
  method: string
  mode: string
}

export interface CacheLike {
  match(request: Request | string): Promise<Response | undefined>
  put(request: Request | string, response: Response): Promise<void>
}

export interface PrunableCache extends CacheLike {
  keys(): Promise<readonly Request[]>
  delete(request: Request): Promise<boolean>
}

export type FetchLike = (request: Request) => Promise<Response>

const NETWORK_ONLY = /^\/(?:api|ws)(?:\/|$)|^\/(?:healthz|sw\.js)$/

/** Same-origin GETs only: the API and the sockets (and the worker script itself) always go to the network. */
export function classifyRequest(request: RequestDescription, origin: string): RequestKind {
  if (request.method !== 'GET') return 'bypass'
  const url = new URL(request.url, origin)
  if (url.origin !== origin || NETWORK_ONLY.test(url.pathname)) return 'bypass'
  if (request.mode === 'navigate') return 'navigate'
  return url.pathname.startsWith('/assets/') ? 'asset' : 'bypass'
}

const ASSET_REFERENCE = /(?:src|href)\s*=\s*["']([^"']+)["']/gi

/** The fingerprinted files an index page loads (scripts, styles, preloads), as same-origin paths. */
export function extractAssetUrls(html: string): string[] {
  const found = new Set<string>()
  for (const match of html.matchAll(ASSET_REFERENCE)) {
    const reference = match[1] ?? ''
    try {
      const url = new URL(reference, 'http://shell.invalid')
      if (url.origin === 'http://shell.invalid' && url.pathname.startsWith('/assets/')) found.add(url.pathname)
    } catch {
      // not a URL: not an asset
    }
  }
  return [...found]
}

/** The files a script or stylesheet names: dynamic imports, preload lists and `url(...)`, whatever the quoting. */
const FILE_NAME = /[\w.-]+\.(?:m?js|css|woff2?|ttf|otf|png|jpe?g|gif|svg|webp|avif)/gi

export const referencedFiles = (text: string): Set<string> => new Set(text.match(FILE_NAME))

const isCode = (path: string): boolean => /\.(?:m?js|css)$/i.test(path)

/**
 * Drops the cached `/assets/*` files that the current shell no longer leads to, so the cache does not keep one copy per
 * deploy. What counts as current is the closure from the shell: its scripts and styles, then every cached file those
 * name (lazy chunks, fonts), and so on.
 */
export async function pruneAssets(cache: PrunableCache): Promise<void> {
  const shell = await cache.match(SHELL_URL)
  if (!shell) return
  const entries = new Map<string, Request>()
  const requests = (await cache.keys()).filter((request) => new URL(request.url).pathname.startsWith('/assets/'))
  for (const request of requests) entries.set(new URL(request.url).pathname, request)
  const byName = new Map([...entries.keys()].map((path) => [path.slice(path.lastIndexOf('/') + 1), path]))
  const current = new Set<string>()
  const pending = extractAssetUrls(await shell.text())
  for (let path = pending.pop(); path !== undefined; path = pending.pop()) {
    if (current.has(path)) continue
    current.add(path)
    const request = entries.get(path)
    const response = request && isCode(path) ? await cache.match(request) : undefined
    if (!response) continue
    for (const name of referencedFiles(await response.text())) {
      const next = byName.get(name)
      if (next && !current.has(next)) pending.push(next)
    }
  }
  await Promise.all(requests.filter((r) => !current.has(new URL(r.url).pathname)).map((r) => cache.delete(r)))
}

/** A navigation to a file that is not the app (the manifest, say) must not become the offline shell. */
const isHtml = (response: Response): boolean =>
  response.status === 200 && (response.headers.get('content-type') ?? '').includes('text/html')

/**
 * Navigations: the network first, so a deployed update shows up at once, and the last good shell when offline. Every
 * client-side route is the same page, so one cached `index.html` serves them all. `onShellChanged` runs when the page
 * differs from the cached one (a new deploy).
 */
export async function networkFirstShell(
  request: Request,
  fetchFn: FetchLike,
  cache: CacheLike,
  onShellChanged?: () => void
): Promise<Response> {
  try {
    const response = await fetchFn(request)
    if (isHtml(response)) {
      const previous = await cache.match(SHELL_URL)
      const changed = !previous || (await previous.text()) !== (await response.clone().text())
      await cache.put(SHELL_URL, response.clone())
      if (changed) onShellChanged?.()
    }
    return response
  } catch (err) {
    const shell = await cache.match(SHELL_URL)
    if (shell) return shell
    throw err
  }
}

/** Fingerprinted assets never change under their name: the cache wins, a miss is fetched and kept. */
export async function cacheFirst(request: Request, fetchFn: FetchLike, cache: CacheLike): Promise<Response> {
  const hit = await cache.match(request)
  if (hit) return hit
  const response = await fetchFn(request)
  if (response.status === 200) await cache.put(request, response.clone())
  return response
}
