import { describe, expect, it, vi } from 'vitest'
import {
  cacheFirst,
  classifyRequest,
  extractAssetUrls,
  networkFirstShell,
  pruneAssets,
  referencedFiles,
  SHELL_URL,
  type PrunableCache
} from './cache'

const ORIGIN = 'https://relay.example.com'

const kind = (path: string, init: { method?: string; mode?: string } = {}) =>
  classifyRequest({ url: `${ORIGIN}${path}`, method: init.method ?? 'GET', mode: init.mode ?? 'cors' }, ORIGIN)

describe('classifyRequest', () => {
  it('routes navigations to the shell, except the API and the sockets', () => {
    expect(kind('/', { mode: 'navigate' })).toBe('navigate')
    expect(kind('/d/d1/w/w1/c/c1', { mode: 'navigate' })).toBe('navigate')
    expect(kind('/pair', { mode: 'navigate' })).toBe('navigate')
    expect(kind('/api/me', { mode: 'navigate' })).toBe('bypass')
    expect(kind('/ws/web', { mode: 'navigate' })).toBe('bypass')
    expect(kind('/healthz', { mode: 'navigate' })).toBe('bypass')
    expect(kind('/sw.js', { mode: 'navigate' })).toBe('bypass')
  })

  it('caches the fingerprinted assets only', () => {
    expect(kind('/assets/index-abc123.js', { mode: 'no-cors' })).toBe('asset')
    expect(kind('/assets/fonts/geist.woff2')).toBe('asset')
    expect(kind('/icon-192.png')).toBe('bypass')
    expect(kind('/manifest.webmanifest')).toBe('bypass')
    expect(kind('/api/devices')).toBe('bypass')
    expect(kind('/sw.js')).toBe('bypass')
  })

  it('leaves unsafe methods and other origins alone', () => {
    expect(kind('/api/logout', { method: 'POST', mode: 'cors' })).toBe('bypass')
    expect(kind('/assets/a.js', { method: 'POST' })).toBe('bypass')
    expect(classifyRequest({ url: 'https://cdn.test/assets/a.js', method: 'GET', mode: 'cors' }, ORIGIN)).toBe('bypass')
  })
})

describe('extractAssetUrls', () => {
  it('lists the scripts, styles and preloads of the page once', () => {
    const html = `<!doctype html><head>
      <script src="/themeBoot.js"></script>
      <script type="module" crossorigin src="/assets/index-AbC123.js"></script>
      <link rel="modulepreload" crossorigin href="/assets/vendor-9f8e7d.js">
      <link rel="stylesheet" crossorigin href='/assets/index-1a2b3c.css'>
      <link rel="manifest" href="/manifest.webmanifest">
      <script src="https://cdn.test/assets/evil.js"></script>
      <link rel="modulepreload" href="/assets/vendor-9f8e7d.js">
    </head>`
    expect(extractAssetUrls(html)).toEqual([
      '/assets/index-AbC123.js',
      '/assets/vendor-9f8e7d.js',
      '/assets/index-1a2b3c.css'
    ])
  })

  it('finds nothing in a page without assets', () => {
    expect(extractAssetUrls('<html><body>no assets</body></html>')).toEqual([])
  })
})

function fakeCache(): PrunableCache & { entries: Map<string, Response> } {
  const entries = new Map<string, Response>()
  const keyOf = (request: Request | string): string => (typeof request === 'string' ? request : request.url)
  return {
    entries,
    match: (request) => Promise.resolve(entries.get(keyOf(request))?.clone()),
    put: (request, response) => {
      entries.set(keyOf(request), response)
      return Promise.resolve()
    },
    keys: () => Promise.resolve([...entries.keys()].map((url) => new Request(new URL(url, ORIGIN)))),
    delete: (request) => Promise.resolve(entries.delete(request.url))
  }
}

const html = (body: string, init: ResponseInit = {}): Response =>
  new Response(body, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' }, ...init })

const request = (path: string): Request => new Request(`${ORIGIN}${path}`)

describe('networkFirstShell', () => {
  it('returns the network page and keeps it as the shell', async () => {
    const cache = fakeCache()
    const response = await networkFirstShell(request('/pair'), () => Promise.resolve(html('fresh')), cache)
    expect(await response.text()).toBe('fresh')
    expect(await cache.entries.get(SHELL_URL)?.text()).toBe('fresh')
  })

  it('falls back to the cached shell when the network fails', async () => {
    const cache = fakeCache()
    await cache.put(SHELL_URL, html('cached'))
    const offline = vi.fn(() => Promise.reject(new TypeError('offline')))
    const response = await networkFirstShell(request('/d/1/w/2'), offline, cache)
    expect(await response.text()).toBe('cached')
  })

  it('reports a page that differs from the cached one, once', async () => {
    const cache = fakeCache()
    const changed = vi.fn()
    await networkFirstShell(request('/'), () => Promise.resolve(html('v1')), cache, changed)
    expect(changed).toHaveBeenCalledTimes(1)
    await networkFirstShell(request('/pair'), () => Promise.resolve(html('v1')), cache, changed)
    expect(changed).toHaveBeenCalledTimes(1)
    await networkFirstShell(request('/'), () => Promise.resolve(html('v2')), cache, changed)
    expect(changed).toHaveBeenCalledTimes(2)
  })

  it('does not report the fallback to the cached shell', async () => {
    const cache = fakeCache()
    await cache.put(SHELL_URL, html('cached'))
    const changed = vi.fn()
    await networkFirstShell(request('/'), () => Promise.reject(new TypeError('offline')), cache, changed)
    expect(changed).not.toHaveBeenCalled()
  })

  it('rethrows when there is nothing cached', async () => {
    const offline = (): Promise<Response> => Promise.reject(new TypeError('offline'))
    await expect(networkFirstShell(request('/'), offline, fakeCache())).rejects.toThrow('offline')
  })

  it('does not keep an error page nor a file that is not html', async () => {
    const cache = fakeCache()
    await networkFirstShell(request('/'), () => Promise.resolve(html('oops', { status: 500 })), cache)
    const manifest = new Response('{}', { status: 200, headers: { 'content-type': 'application/manifest+json' } })
    await networkFirstShell(request('/manifest.webmanifest'), () => Promise.resolve(manifest), cache)
    expect(cache.entries.size).toBe(0)
  })
})

describe('cacheFirst', () => {
  it('serves a hit without touching the network', async () => {
    const cache = fakeCache()
    await cache.put(`${ORIGIN}/assets/a.js`, new Response('cached'))
    const network = vi.fn(() => Promise.resolve(new Response('network')))
    const response = await cacheFirst(request('/assets/a.js'), network, cache)
    expect(await response.text()).toBe('cached')
    expect(network).not.toHaveBeenCalled()
  })

  it('fetches a miss and keeps it', async () => {
    const cache = fakeCache()
    const response = await cacheFirst(request('/assets/b.js'), () => Promise.resolve(new Response('network')), cache)
    expect(await response.text()).toBe('network')
    expect(await cache.entries.get(`${ORIGIN}/assets/b.js`)?.text()).toBe('network')
  })

  it('does not keep a failed answer', async () => {
    const cache = fakeCache()
    const missing = new Response('nope', { status: 404 })
    const response = await cacheFirst(request('/assets/c.js'), () => Promise.resolve(missing), cache)
    expect(response.status).toBe(404)
    expect(cache.entries.size).toBe(0)
  })
})

describe('referencedFiles', () => {
  it('lists the files a script or stylesheet names, however they are quoted', () => {
    const text = `import("./map-AbCd1234.js");x=["assets/dist-9f8e.js","assets/dist-1a2b.css"];
      @font-face{src:url(/assets/KaTeX_Main-Regular-B22Nviop.woff2?v=1)format("woff2")}`
    expect([...referencedFiles(text)].sort()).toEqual(
      ['dist-1a2b.css', 'dist-9f8e.js', 'KaTeX_Main-Regular-B22Nviop.woff2', 'map-AbCd1234.js'].sort()
    )
  })
})

describe('pruneAssets', () => {
  const put = (cache: ReturnType<typeof fakeCache>, path: string, body = ''): Promise<void> =>
    cache.put(`${ORIGIN}${path}`, new Response(body))
  const cached = (cache: ReturnType<typeof fakeCache>): string[] =>
    [...cache.entries.keys()].map((url) => new URL(url, ORIGIN).pathname).sort()

  it('keeps what the shell leads to (scripts, styles, lazy chunks, fonts) and drops the files of older deploys', async () => {
    const cache = fakeCache()
    await cache.put(
      SHELL_URL,
      html(
        '<script type="module" src="/assets/main-NEW.js"></script><link rel="stylesheet" href="/assets/main-NEW.css">'
      )
    )
    await put(cache, '/assets/main-NEW.js', 'import("./chunk-NEW.js")')
    await put(cache, '/assets/main-NEW.css', '@font-face{src:url(/assets/font-NEW.woff2)}')
    await put(cache, '/assets/chunk-NEW.js', 'import("./deep-NEW.js")')
    await put(cache, '/assets/deep-NEW.js')
    await put(cache, '/assets/font-NEW.woff2')
    await put(cache, '/assets/main-OLD.js', 'import("./chunk-OLD.js")')
    await put(cache, '/assets/chunk-OLD.js')
    await put(cache, '/assets/font-OLD.woff2')
    await put(cache, '/icon-192.png')
    await pruneAssets(cache)
    expect(cached(cache)).toEqual([
      '/',
      '/assets/chunk-NEW.js',
      '/assets/deep-NEW.js',
      '/assets/font-NEW.woff2',
      '/assets/main-NEW.css',
      '/assets/main-NEW.js',
      '/icon-192.png'
    ])
  })

  it('leaves the cache alone without a cached shell to compare with', async () => {
    const cache = fakeCache()
    await put(cache, '/assets/main-OLD.js')
    await pruneAssets(cache)
    expect(cached(cache)).toEqual(['/assets/main-OLD.js'])
  })

  it('survives files that name each other', async () => {
    const cache = fakeCache()
    await cache.put(SHELL_URL, html('<script src="/assets/a-1.js"></script>'))
    await put(cache, '/assets/a-1.js', 'import("./b-2.js")')
    await put(cache, '/assets/b-2.js', 'import("./a-1.js")')
    await pruneAssets(cache)
    expect(cached(cache)).toEqual(['/', '/assets/a-1.js', '/assets/b-2.js'])
  })
})
