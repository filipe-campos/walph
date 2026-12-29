import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { normalizePairingCode, REMOTE_HTTP } from '@shared/remote/http'
import { REMOTE_CLOSE } from '@shared/remote/protocol'
import { PAIRING_TTL_MS } from './pairing'
import { REGISTRATION_TOKEN, TestRelay } from './testing/relay'

const SUBSCRIPTION = { endpoint: 'https://push.example.com/send/abc', keys: { p256dh: 'p256dh-key', auth: 'auth-key' } }

let relay: TestRelay

beforeEach(async () => {
  relay = await TestRelay.start()
})

afterEach(async () => {
  await relay.stop()
})

describe('desktop registration', () => {
  it('requires the registration token', async () => {
    const wrong = await relay.request('POST', REMOTE_HTTP.desktops, { token: 'wrong', body: { name: 'Mac' } })
    expect(wrong.status).toBe(401)
    expect(await wrong.json()).toEqual({ error: 'Unauthorized' })
    expect((await relay.request('POST', REMOTE_HTTP.desktops, { body: { name: 'Mac' } })).status).toBe(401)
  })

  it('returns an id and a token that authenticates the desktop', async () => {
    const response = await relay.request('POST', REMOTE_HTTP.desktops, {
      token: REGISTRATION_TOKEN,
      body: { name: ' Mac\u0007 Studio ' }
    })
    expect(response.status).toBe(200)
    const { desktopId, token } = (await response.json()) as { desktopId: string; token: string }
    expect(desktopId).toMatch(/^[\w-]{22}$/)
    expect(token).toMatch(/^[\w-]{43}$/)
    expect((await relay.request('POST', REMOTE_HTTP.pairings, { token })).status).toBe(200)
  })

  it('rejects a body without a name', async () => {
    const response = await relay.request('POST', REMOTE_HTTP.desktops, { token: REGISTRATION_TOKEN, body: {} })
    expect(response.status).toBe(400)
  })

  it('forgets a desktop that unregisters itself and closes its socket', async () => {
    const { token } = await relay.register()
    const { socket } = await relay.onlineDesktop(token)
    const response = await relay.request('DELETE', REMOTE_HTTP.desktopSelf, { token, contentType: null })
    expect(response.status).toBe(204)
    expect((await socket.closed).code).toBe(REMOTE_CLOSE.revoked)
    expect((await relay.request('POST', REMOTE_HTTP.pairings, { token })).status).toBe(401)
  })
})

describe('pairing', () => {
  it('creates a formatted single-use code with the QR URL', async () => {
    const { token } = await relay.register()
    const response = await relay.request('POST', REMOTE_HTTP.pairings, { token })
    const pairing = (await response.json()) as { code: string; expiresAt: number; url: string }
    expect(pairing.code).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/)
    expect(pairing.expiresAt).toBe(relay.time + PAIRING_TTL_MS)
    expect(pairing.url).toBe(`https://relay.test/pair#${normalizePairingCode(pairing.code)}`)
  })

  it('needs a desktop token', async () => {
    expect((await relay.request('POST', REMOTE_HTTP.pairings)).status).toBe(401)
    expect((await relay.request('POST', REMOTE_HTTP.pairings, { token: REGISTRATION_TOKEN })).status).toBe(401)
  })

  it('redeems a code into a device cookie, once', async () => {
    const { token } = await relay.register()
    const code = await relay.pairingCode(token)
    const response = await relay.request('POST', REMOTE_HTTP.redeem, {
      body: { code: code.toLowerCase().replace('-', ' '), deviceName: 'Pixel\n' }
    })
    expect(response.status).toBe(200)
    const { deviceId } = (await response.json()) as { deviceId: string }
    const cookie = response.headers.getSetCookie()[0] ?? ''
    expect(cookie).toMatch(/^walph_device=[\w-]{43};/)
    expect(cookie).toContain('Max-Age=34560000')
    expect(cookie).toContain('Path=/')
    expect(cookie).toContain('HttpOnly')
    expect(cookie).toContain('Secure')
    expect(cookie).toContain('SameSite=Strict')

    const me = await relay.request('GET', REMOTE_HTTP.me, { cookie: cookie.split(';')[0] })
    expect(await me.json()).toMatchObject({ id: deviceId, name: 'Pixel', online: false, push: false })

    const again = await relay.request('POST', REMOTE_HTTP.redeem, { body: { code, deviceName: 'Other' } })
    expect(again.status).toBe(400)
    expect(await again.json()).toEqual({ error: 'Bad Request' })
  })

  it('rejects unknown, malformed and expired codes', async () => {
    const { token } = await relay.register()
    const redeem = (code: unknown): Promise<Response> =>
      relay.request('POST', REMOTE_HTTP.redeem, { body: { code, deviceName: 'Phone' } })
    expect((await redeem('0000-0000')).status).toBe(400)
    expect((await redeem('short')).status).toBe(400)
    expect((await redeem(42)).status).toBe(400)

    const code = await relay.pairingCode(token)
    relay.time += PAIRING_TTL_MS
    expect((await redeem(code)).status).toBe(400)
  })

  it('invalidates the previous code of the desktop', async () => {
    const { token } = await relay.register()
    const first = await relay.pairingCode(token)
    await relay.pairingCode(token)
    const response = await relay.request('POST', REMOTE_HTTP.redeem, { body: { code: first, deviceName: 'Phone' } })
    expect(response.status).toBe(400)
  })

  it('defaults the device name and replaces the device of a browser that pairs again', async () => {
    const { token } = await relay.register()
    const { cookie } = await relay.pair(token, '   ')
    expect(await (await relay.request('GET', REMOTE_HTTP.me, { cookie })).json()).toMatchObject({ name: 'Browser' })

    const code = await relay.pairingCode(token)
    const again = await relay.request('POST', REMOTE_HTTP.redeem, { cookie, body: { code, deviceName: 'Phone' } })
    expect(again.status).toBe(200)
    expect((await relay.request('GET', REMOTE_HTTP.me, { cookie })).status).toBe(401)
    const devices = (await (await relay.request('GET', REMOTE_HTTP.devices, { token })).json()) as unknown[]
    expect(devices).toHaveLength(1)
  })

  it('rate limits redeem attempts', async () => {
    const statuses: number[] = []
    for (let i = 0; i < 11; i++) {
      const response = await relay.request('POST', REMOTE_HTTP.redeem, { body: { code: '0000-0000', deviceName: 'x' } })
      statuses.push(response.status)
    }
    expect(statuses.slice(0, 10).every((status) => status === 400)).toBe(true)
    expect(statuses[10]).toBe(429)
  })

  it('refuses a redeem without the JSON type or from another origin', async () => {
    const { token } = await relay.register()
    const code = await relay.pairingCode(token)
    const body = { code, deviceName: 'Phone' }
    expect((await relay.request('POST', REMOTE_HTTP.redeem, { body, origin: 'https://evil.test' })).status).toBe(403)
    expect((await relay.request('POST', REMOTE_HTTP.redeem, { body, origin: null })).status).toBe(403)
    expect((await relay.request('POST', REMOTE_HTTP.redeem, { body, contentType: 'text/plain' })).status).toBe(403)
    expect((await relay.request('POST', REMOTE_HTTP.redeem, { body })).status).toBe(200)
  })
})

describe('devices', () => {
  it('lists the devices for a desktop or a device', async () => {
    const { token } = await relay.register()
    const phone = await relay.pair(token, 'Phone')
    const tablet = await relay.pair(token, 'Tablet')
    await relay.request('POST', REMOTE_HTTP.pushSubscription, { cookie: tablet.cookie, body: SUBSCRIPTION })
    await relay.connectWeb(phone.cookie)

    const expected = [
      { id: phone.deviceId, name: 'Phone', online: true, push: false },
      { id: tablet.deviceId, name: 'Tablet', online: false, push: true }
    ]
    const byDesktop = await relay.request('GET', REMOTE_HTTP.devices, { token })
    expect(await byDesktop.json()).toMatchObject(expected)
    const byDevice = await relay.request('GET', REMOTE_HTTP.devices, { cookie: phone.cookie })
    expect(await byDevice.json()).toMatchObject(expected)
    expect((await relay.request('GET', REMOTE_HTTP.devices)).status).toBe(401)
  })

  it('revokes a device and closes its sockets', async () => {
    const { token } = await relay.register()
    const phone = await relay.pair(token, 'Phone')
    const { socket } = await relay.connectWeb(phone.cookie)
    const response = await relay.request('DELETE', `${REMOTE_HTTP.devices}/${phone.deviceId}`, { token })
    expect(response.status).toBe(204)
    expect((await socket.closed).code).toBe(REMOTE_CLOSE.revoked)
    expect((await relay.request('GET', REMOTE_HTTP.me, { cookie: phone.cookie })).status).toBe(401)
    expect((await relay.request('DELETE', `${REMOTE_HTTP.devices}/${phone.deviceId}`, { token })).status).toBe(404)
  })

  it('lets a device revoke another one, with the CSRF guard', async () => {
    const { token } = await relay.register()
    const phone = await relay.pair(token, 'Phone')
    const tablet = await relay.pair(token, 'Tablet')
    const path = `${REMOTE_HTTP.devices}/${tablet.deviceId}`
    expect((await relay.request('DELETE', path, { cookie: phone.cookie, origin: 'https://evil.test' })).status).toBe(
      403
    )
    expect((await relay.request('DELETE', path, { cookie: phone.cookie, contentType: null })).status).toBe(403)
    expect((await relay.request('DELETE', path, { cookie: phone.cookie })).status).toBe(204)
    expect((await relay.request('GET', REMOTE_HTTP.me, { cookie: tablet.cookie })).status).toBe(401)
  })

  it('answers /me only with a valid cookie', async () => {
    expect((await relay.request('GET', REMOTE_HTTP.me)).status).toBe(401)
    expect((await relay.request('GET', REMOTE_HTTP.me, { cookie: 'walph_device=forged' })).status).toBe(401)
  })

  it('logs a device out: revoked and cookie cleared', async () => {
    const { token } = await relay.register()
    const phone = await relay.pair(token)
    const { socket } = await relay.connectWeb(phone.cookie)
    const response = await relay.request('POST', REMOTE_HTTP.logout, { cookie: phone.cookie })
    expect(response.status).toBe(204)
    expect(response.headers.getSetCookie()[0]).toMatch(/^walph_device=;.*Expires=Thu, 01 Jan 1970/)
    expect((await socket.closed).code).toBe(REMOTE_CLOSE.revoked)
    expect((await relay.request('GET', REMOTE_HTTP.me, { cookie: phone.cookie })).status).toBe(401)
  })
})

describe('push subscription', () => {
  it('serves the VAPID public key, generated once and kept across restarts', async () => {
    const first = (await (await relay.request('GET', REMOTE_HTTP.pushKey)).json()) as { publicKey: string }
    expect(first.publicKey).toMatch(/^[\w-]{87}$/)
    await relay.stop({ keepData: true })
    relay = await TestRelay.start({ dataDir: relay.dataDir })
    const second = (await (await relay.request('GET', REMOTE_HTTP.pushKey)).json()) as { publicKey: string }
    expect(second.publicKey).toBe(first.publicKey)
  })

  it('stores and removes the subscription of the calling device', async () => {
    const { token } = await relay.register()
    const { cookie } = await relay.pair(token)
    const me = async (): Promise<unknown> => (await relay.request('GET', REMOTE_HTTP.me, { cookie })).json()

    const invalid = { ...SUBSCRIPTION, endpoint: 'http://push.example.com' }
    expect((await relay.request('POST', REMOTE_HTTP.pushSubscription, { cookie, body: invalid })).status).toBe(400)
    expect((await relay.request('POST', REMOTE_HTTP.pushSubscription, { body: SUBSCRIPTION })).status).toBe(401)

    expect((await relay.request('POST', REMOTE_HTTP.pushSubscription, { cookie, body: SUBSCRIPTION })).status).toBe(204)
    expect(await me()).toMatchObject({ push: true })
    expect((await relay.request('DELETE', REMOTE_HTTP.pushSubscription, { cookie })).status).toBe(204)
    expect(await me()).toMatchObject({ push: false })
  })

  it('moves an endpoint to the device that subscribes with it', async () => {
    const { token } = await relay.register()
    const phone = await relay.pair(token, 'Phone')
    const tablet = await relay.pair(token, 'Tablet')
    await relay.request('POST', REMOTE_HTTP.pushSubscription, { cookie: phone.cookie, body: SUBSCRIPTION })
    await relay.request('POST', REMOTE_HTTP.pushSubscription, { cookie: tablet.cookie, body: SUBSCRIPTION })
    const devices = await (await relay.request('GET', REMOTE_HTTP.devices, { token })).json()
    expect(devices).toMatchObject([{ push: false }, { push: true }])
  })
})

describe('server', () => {
  it('answers the health check', async () => {
    const response = await relay.request('GET', REMOTE_HTTP.health)
    expect(await response.json()).toEqual({ ok: true })
  })

  it('answers unknown API routes with a JSON 404 and no caching', async () => {
    const response = await relay.request('GET', '/api/nothing')
    expect(response.status).toBe(404)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.json()).toEqual({ error: 'Not Found' })
  })

  it('answers malformed JSON with a generic 400', async () => {
    const response = await fetch(`${relay.url}${REMOTE_HTTP.desktops}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${REGISTRATION_TOKEN}`, 'content-type': 'application/json' },
      body: '{"name":'
    })
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'Bad Request' })
  })

  it('keeps desktops and devices across a restart', async () => {
    const { token } = await relay.register('Laptop')
    const { cookie, deviceId } = await relay.pair(token)
    await relay.stop({ keepData: true })
    relay = await TestRelay.start({ dataDir: relay.dataDir })

    expect(await (await relay.request('GET', REMOTE_HTTP.me, { cookie })).json()).toMatchObject({ id: deviceId })
    const { hello } = await relay.connectWeb(cookie)
    expect(hello.desktops).toMatchObject([{ name: 'Laptop', online: false }])
    expect((await relay.request('POST', REMOTE_HTTP.pairings, { token })).status).toBe(200)
  })
})
