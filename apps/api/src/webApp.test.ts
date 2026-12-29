import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { REMOTE_HTTP } from '@shared/remote/http'
import { TestRelay } from './testing/relay'
import { CONTENT_SECURITY_POLICY } from './webApp'

const INDEX = '<!doctype html><title>Walph</title>'

let webRoot: string
let relay: TestRelay

const get = (path: string, accept = 'text/html'): Promise<Response> =>
  fetch(`${relay.url}${path}`, { headers: { accept } })

beforeAll(async () => {
  webRoot = await mkdtemp(join(tmpdir(), 'walph-web-'))
  await mkdir(join(webRoot, 'assets'))
  await writeFile(join(webRoot, 'index.html'), INDEX)
  await writeFile(join(webRoot, 'sw.js'), 'self.addEventListener("push", () => {})')
  await writeFile(join(webRoot, 'assets', 'index-abc123.js'), 'console.log(1)')
  relay = await TestRelay.start({ config: { webRoot } })
})

afterAll(async () => {
  await relay.stop()
  await rm(webRoot, { recursive: true, force: true })
})

describe('web app', () => {
  it('serves index.html with the security headers', async () => {
    const response = await get('/')
    expect(response.status).toBe(200)
    expect(await response.text()).toBe(INDEX)
    expect(response.headers.get('content-security-policy')).toBe(CONTENT_SECURITY_POLICY)
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(response.headers.get('referrer-policy')).toBe('no-referrer')
    expect(response.headers.get('strict-transport-security')).toBe('max-age=31536000')
    expect(response.headers.get('cache-control')).toBe('no-cache')
  })

  it('falls back to index.html for client-side routes', async () => {
    for (const path of ['/pair', '/d/desktop/w/workspace/c/conversation']) {
      const response = await get(path)
      expect(response.status).toBe(200)
      expect(await response.text()).toBe(INDEX)
      expect(response.headers.get('content-security-policy')).toBe(CONTENT_SECURITY_POLICY)
    }
  })

  it('does not fall back for the API, sockets, health, missing files or non-HTML requests', async () => {
    expect((await get('/api/unknown')).status).toBe(404)
    expect((await get('/ws/unknown')).status).toBe(404)
    expect(await (await get(REMOTE_HTTP.health)).json()).toEqual({ ok: true })
    expect((await get('/missing.png', 'image/png')).status).toBe(404)
  })

  it('caches the fingerprinted assets forever and revalidates the service worker', async () => {
    const asset = await get('/assets/index-abc123.js', '*/*')
    expect(asset.status).toBe(200)
    expect(asset.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    const worker = await get('/sw.js', '*/*')
    expect(worker.status).toBe(200)
    expect(worker.headers.get('cache-control')).toBe('no-cache')
  })
})
