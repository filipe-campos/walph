import { afterEach, describe, expect, it, vi } from 'vitest'
import { createPairing, forgetDesktop, listDevices, registerDesktop, revokeDevice } from './relayHttp'

const respond = (status: number, body?: unknown): Response =>
  new Response(body === undefined ? null : JSON.stringify(body), { status })

afterEach(() => vi.unstubAllGlobals())

describe('relay HTTP calls', () => {
  it('registers with the registration token and checks the answer', async () => {
    const fetch = vi.fn(async () => respond(200, { desktopId: 'd1', token: 'tk' }))
    vi.stubGlobal('fetch', fetch)
    await expect(registerDesktop('https://relay.test', 'reg', 'mac')).resolves.toEqual({ desktopId: 'd1', token: 'tk' })
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://relay.test/api/desktops')
    expect(init.headers).toMatchObject({ Authorization: 'Bearer reg' })
    expect(init.body).toBe('{"name":"mac"}')
    fetch.mockResolvedValueOnce(respond(200, { desktopId: 'd1' }))
    await expect(registerDesktop('https://relay.test', 'reg', 'mac')).rejects.toThrow()
  })

  it('turns refusals, server errors and network failures into translated errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => respond(401))
    )
    await expect(createPairing('https://relay.test', 'tk')).rejects.toThrow()
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => respond(500))
    )
    await expect(createPairing('https://relay.test', 'tk')).rejects.toThrow('500')
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new Error('offline')))
    )
    await expect(createPairing('https://relay.test', 'tk')).rejects.toThrow()
  })

  it('reads pairings and devices, dropping malformed entries', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => respond(200, { code: 'ABCD-EFGH', expiresAt: 5, url: 'https://x/pair#A' }))
    )
    await expect(createPairing('https://relay.test', 'tk')).resolves.toMatchObject({ code: 'ABCD-EFGH' })
    const devices = [
      { id: 'p1', name: 'Phone', createdAt: 1, lastSeenAt: 2, online: true, push: true },
      { id: 'p2', name: 'Tablet', createdAt: 1, lastSeenAt: 'x' },
      { name: 'broken' }
    ]
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => respond(200, devices))
    )
    await expect(listDevices('https://relay.test', 'tk')).resolves.toEqual([
      { id: 'p1', name: 'Phone', createdAt: 1, lastSeenAt: 2, online: true, push: true },
      { id: 'p2', name: 'Tablet', createdAt: 1, lastSeenAt: null, online: false, push: false }
    ])
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => respond(200, { not: 'a list' }))
    )
    await expect(listDevices('https://relay.test', 'tk')).rejects.toThrow()
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('<html>proxy</html>', { status: 200 }))
    )
    await expect(listDevices('https://relay.test', 'tk')).rejects.toThrow()
  })

  it('revokes and forgets with 204 answers', async () => {
    const fetch = vi.fn(async (_url: string) => respond(204))
    vi.stubGlobal('fetch', fetch)
    await revokeDevice('https://relay.test', 'tk', 'p/1')
    await forgetDesktop('https://relay.test', 'tk')
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      'https://relay.test/api/devices/p%2F1',
      'https://relay.test/api/desktops/self'
    ])
  })
})
