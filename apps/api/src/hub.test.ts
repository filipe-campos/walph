import { afterEach, describe, expect, it } from 'vitest'
import { REMOTE_CLOSE, REMOTE_SOCKET_PATHS } from '@shared/remote/protocol'
import type { HubTimings } from './hub'
import { PUBLIC_URL, TestRelay } from './testing/relay'
import { TestSocket } from './testing/socket'

let relay: TestRelay

async function start(timings: Partial<HubTimings> = {}): Promise<TestRelay> {
  relay = await TestRelay.start({ timings })
  return relay
}

/** A registered desktop online and a paired device with an open web socket. */
async function connected(timings: Partial<HubTimings> = {}) {
  await start(timings)
  const { desktopId, token } = await relay.register()
  const desktop = await relay.onlineDesktop(token)
  const device = await relay.pair(token)
  const web = await relay.connectWeb(device.cookie)
  return { desktopId, token, desktop: desktop.socket, device, web: web.socket, hello: web.hello }
}

afterEach(async () => {
  await relay.stop()
})

describe('web socket', () => {
  it('is refused without a valid cookie or with another origin, before the upgrade', async () => {
    await start()
    const { token } = await relay.register()
    const { cookie } = await relay.pair(token)
    const url = relay.wsUrl(REMOTE_SOCKET_PATHS.web)
    expect(await TestSocket.rejection(url, { origin: PUBLIC_URL })).toBe(401)
    expect(await TestSocket.rejection(url, { origin: PUBLIC_URL, cookie: 'walph_device=forged' })).toBe(401)
    expect(await TestSocket.rejection(url, { cookie, origin: 'https://evil.test' })).toBe(403)
    expect(await TestSocket.rejection(url, { cookie })).toBe(403)
  })

  it('says hello with the device and the desktops', async () => {
    const { desktopId, device, hello } = await connected()
    expect(hello).toEqual({
      t: 'hello',
      deviceId: device.deviceId,
      deviceName: 'Phone',
      desktops: [
        {
          id: desktopId,
          name: 'Workstation',
          online: true,
          platform: 'darwin',
          appVersion: '1.0.0',
          lastSeenAt: relay.time,
          connectedAt: relay.time
        }
      ]
    })
  })

  it('answers ping with pong', async () => {
    const { web, desktop } = await connected()
    web.send({ t: 'ping' })
    expect(await web.nextOf('pong')).toEqual({ t: 'pong' })
    desktop.send({ t: 'ping' })
    expect(await desktop.nextOf('pong')).toEqual({ t: 'pong' })
  })

  it('ignores malformed frames without closing', async () => {
    const { web } = await connected()
    web.send('not json')
    web.send({ t: 'rpc' })
    web.send({ t: 'nothing' })
    web.send({ t: 'ping' })
    expect(await web.nextOf('pong')).toEqual({ t: 'pong' })
  })
})

describe('desktop socket', () => {
  it('closes a desktop that does not say hello in time', async () => {
    await start({ helloTimeoutMs: 50 })
    const socket = await relay.track(TestSocket.open(relay.wsUrl(REMOTE_SOCKET_PATHS.desktop)))
    expect((await socket.closed).code).toBe(REMOTE_CLOSE.helloTimeout)
  })

  it('closes an anonymous desktop socket that sends anything but a small hello', async () => {
    await start()
    const chatty = await relay.track(TestSocket.open(relay.wsUrl(REMOTE_SOCKET_PATHS.desktop)))
    chatty.send({ t: 'ping' })
    expect((await chatty.closed).code).toBe(REMOTE_CLOSE.badProtocol)
    const big = await relay.track(TestSocket.open(relay.wsUrl(REMOTE_SOCKET_PATHS.desktop)))
    big.send({ t: 'hello', v: 1, token: 'x'.repeat(20_000), name: 'n', appVersion: '1', platform: 'p' })
    expect((await big.closed).code).toBe(REMOTE_CLOSE.badProtocol)
  })

  it('closes a hello with an unknown token', async () => {
    await start()
    const socket = await relay.connectDesktop('not-a-token')
    expect((await socket.closed).code).toBe(REMOTE_CLOSE.unauthorized)
  })

  it('closes a hello of another protocol version, or malformed', async () => {
    await start()
    const { token } = await relay.register()
    expect((await (await relay.connectDesktop(token, { v: 999 })).closed).code).toBe(REMOTE_CLOSE.badProtocol)
    expect((await (await relay.connectDesktop(token, { name: 3 })).closed).code).toBe(REMOTE_CLOSE.badProtocol)
  })

  it('welcomes the desktop, records its details and tells the web clients', async () => {
    await start()
    const { desktopId, token } = await relay.register()
    const { cookie } = await relay.pair(token)
    const { socket: web, hello } = await relay.connectWeb(cookie)
    expect(hello.desktops).toMatchObject([{ id: desktopId, online: false, lastSeenAt: null, platform: null }])

    relay.time += 1000
    const { welcome, interest, socket } = await relay.onlineDesktop(token)
    expect(welcome).toEqual({ t: 'welcome', desktopId })
    expect(interest).toEqual({ t: 'interest', targets: [] })
    expect(await web.nextOf('desktops')).toEqual({
      t: 'desktops',
      desktops: [
        {
          id: desktopId,
          name: 'Workstation',
          online: true,
          platform: 'darwin',
          appVersion: '1.0.0',
          lastSeenAt: relay.time,
          connectedAt: relay.time
        }
      ]
    })

    relay.time += 1000
    await socket.close()
    expect(await web.nextOf('desktops')).toMatchObject({
      desktops: [{ online: false, lastSeenAt: relay.time, connectedAt: null }]
    })
  })

  it('replaces the older socket of the same desktop', async () => {
    await start()
    const { token } = await relay.register()
    const first = await relay.onlineDesktop(token)
    const second = await relay.onlineDesktop(token)
    expect((await first.socket.closed).code).toBe(REMOTE_CLOSE.replaced)
    second.socket.send({ t: 'ping' })
    expect(await second.socket.nextOf('pong')).toEqual({ t: 'pong' })
  })

  it('pings the peers that answer and drops the ones silent for two heartbeats', async () => {
    const { desktop, web } = await connected({ heartbeatMs: 100 })
    for (let beat = 0; beat < 4; beat++) {
      await desktop.nextOf('ping')
      desktop.send({ t: 'pong' })
    }
    expect((await web.closed).code).toBe(1006)
    expect(desktop.ws.readyState).toBe(desktop.ws.OPEN)
  })
})

describe('rpc', () => {
  it('forwards a call to the desktop and routes the result back', async () => {
    const { desktopId, desktop, web, device } = await connected()
    web.send({ t: 'rpc', rpcId: 'web-1', desktopId, method: 'workspaces', args: [] })
    const call = await desktop.nextOf('rpc')
    expect(call).toEqual({
      t: 'rpc',
      rpcId: expect.any(String),
      deviceId: device.deviceId,
      method: 'workspaces',
      args: []
    })
    expect(call.rpcId).not.toBe('web-1')

    desktop.send({ t: 'result', rpcId: call.rpcId, ok: true, value: [{ id: 'w1' }] })
    expect(await web.nextOf('result')).toEqual({ t: 'result', rpcId: 'web-1', ok: true, value: [{ id: 'w1' }] })

    desktop.send({ t: 'result', rpcId: call.rpcId, ok: true, value: 'late' })
    web.send({ t: 'rpc', rpcId: 'web-2', desktopId, method: 'sessions', args: ['w1'] })
    const second = await desktop.nextOf('rpc')
    desktop.send({ t: 'result', rpcId: second.rpcId, ok: false, error: { code: 'workspaceGone', message: 'gone' } })
    expect(await web.nextOf('result')).toEqual({
      t: 'result',
      rpcId: 'web-2',
      ok: false,
      error: { code: 'workspaceGone', message: 'gone' }
    })
    expect(await web.drain((frame) => frame.t === 'result')).toEqual([])
  })

  it('refuses unknown methods and offline desktops', async () => {
    const { desktopId, desktop, web } = await connected()
    web.send({ t: 'rpc', rpcId: 'a', desktopId, method: 'deleteEverything', args: [] })
    expect(await web.nextOf('result')).toMatchObject({ rpcId: 'a', ok: false, error: { code: 'badRequest' } })
    web.send({ t: 'rpc', rpcId: 'b', desktopId, method: 'toString', args: [] })
    expect(await web.nextOf('result')).toMatchObject({ rpcId: 'b', ok: false, error: { code: 'badRequest' } })
    web.send({ t: 'rpc', rpcId: 'c', desktopId: 'unknown', method: 'workspaces', args: [] })
    expect(await web.nextOf('result')).toMatchObject({ rpcId: 'c', ok: false, error: { code: 'desktopOffline' } })

    await desktop.close()
    web.send({ t: 'rpc', rpcId: 'd', desktopId, method: 'workspaces', args: [] })
    expect(await web.nextOf('result')).toMatchObject({ rpcId: 'd', ok: false, error: { code: 'desktopOffline' } })
  })

  it('answers timeout when the desktop does not answer in time, and ignores the late result', async () => {
    const { desktopId, desktop, web } = await connected({ rpcTimeoutMs: () => 50 })
    web.send({ t: 'rpc', rpcId: 'slow', desktopId, method: 'usage', args: ['w1'] })
    const call = await desktop.nextOf('rpc')
    expect(await web.nextOf('result')).toMatchObject({ rpcId: 'slow', ok: false, error: { code: 'timeout' } })
    desktop.send({ t: 'result', rpcId: call.rpcId, ok: true, value: null })
    expect(await web.drain((frame) => frame.t === 'result')).toEqual([])
  })

  it('fails the pending calls of a desktop that disconnects', async () => {
    const { desktopId, desktop, web } = await connected()
    web.send({ t: 'rpc', rpcId: 'p1', desktopId, method: 'workspaces', args: [] })
    web.send({ t: 'rpc', rpcId: 'p2', desktopId, method: 'open', args: ['w1', {}] })
    await desktop.nextOf('rpc')
    await desktop.nextOf('rpc')
    desktop.ws.terminate()
    const results = [await web.nextOf('result'), await web.nextOf('result')]
    expect(results.map((r) => r.rpcId).sort()).toEqual(['p1', 'p2'])
    for (const result of results) expect(result).toMatchObject({ ok: false, error: { code: 'desktopOffline' } })
  })

  it('does not let a desktop answer the calls of another one', async () => {
    const { desktopId, desktop, web } = await connected()
    const other = await relay.register('Other')
    const otherDesktop = await relay.onlineDesktop(other.token)
    web.send({ t: 'rpc', rpcId: 'x', desktopId, method: 'workspaces', args: [] })
    const call = await desktop.nextOf('rpc')
    otherDesktop.socket.send({ t: 'result', rpcId: call.rpcId, ok: true, value: 'forged' })
    desktop.send({ t: 'result', rpcId: call.rpcId, ok: true, value: 'real' })
    expect(await web.nextOf('result')).toMatchObject({ rpcId: 'x', value: 'real' })
  })
})

describe('events and interest', () => {
  const claudeEvent = (workspaceId: string, conversationId: string) => ({
    type: 'claude',
    workspaceId,
    event: { type: 'status', id: conversationId, status: 'running' }
  })

  it('fans workspaces and conversationRemoved out to every web client, claude only to subscribers', async () => {
    const { desktopId, token, desktop, web } = await connected()
    const other = await relay.connectWeb((await relay.pair(token, 'Tablet')).cookie)

    web.send({ t: 'subscribe', desktopId, workspaceId: 'w1', conversationId: 'c1' })
    await desktop.nextOf('interest')

    const workspaces = { type: 'workspaces', workspaces: [] }
    desktop.send({ t: 'event', seq: 1, event: workspaces })
    expect(await web.nextOf('event')).toEqual({ t: 'event', desktopId, seq: 1, event: workspaces })
    expect(await other.socket.nextOf('event')).toEqual({ t: 'event', desktopId, seq: 1, event: workspaces })

    const removed = { type: 'conversationRemoved', workspaceId: 'w1', conversationId: 'c9' }
    desktop.send({ t: 'event', seq: 2, event: removed })
    expect(await other.socket.nextOf('event')).toMatchObject({ seq: 2, event: removed })
    expect(await web.nextOf('event')).toMatchObject({ seq: 2, event: removed })

    desktop.send({ t: 'event', seq: 3, event: claudeEvent('w1', 'c1') })
    desktop.send({ t: 'event', seq: 4, event: claudeEvent('w1', 'c2') })
    desktop.send({ t: 'event', seq: 5, event: { type: 'claude', workspaceId: 'w1', event: { id: 7 } } })
    desktop.send({ t: 'event', seq: 6, event: { type: 'somethingNew' } })
    expect(await web.nextOf('event')).toEqual({ t: 'event', desktopId, seq: 3, event: claudeEvent('w1', 'c1') })
    expect(await web.drain((frame) => frame.t === 'event')).toEqual([])
    expect(await other.socket.drain((frame) => frame.t === 'event', 0)).toEqual([])
  })

  it('sends the desktop the union of the subscriptions, deduplicated and ordered', async () => {
    const { desktopId, token, desktop, web } = await connected()
    const other = await relay.connectWeb((await relay.pair(token, 'Tablet')).cookie)

    web.send({ t: 'subscribe', desktopId, workspaceId: 'w2', conversationId: 'c1' })
    web.send({ t: 'subscribe', desktopId, workspaceId: 'w1', conversationId: 'c2' })
    other.socket.send({ t: 'subscribe', desktopId, workspaceId: 'w1', conversationId: 'c2' })
    other.socket.send({ t: 'subscribe', desktopId, workspaceId: 'w1', conversationId: 'c1' })
    other.socket.send({ t: 'subscribe', desktopId: 'another', workspaceId: 'w9', conversationId: 'c9' })
    const union = [
      { workspaceId: 'w1', conversationId: 'c1' },
      { workspaceId: 'w1', conversationId: 'c2' },
      { workspaceId: 'w2', conversationId: 'c1' }
    ]
    // The two sockets' frames may straddle a debounce window: partial unions can come first.
    await desktop.next((frame) => frame.t === 'interest' && JSON.stringify(frame.targets) === JSON.stringify(union))
    await desktop.drain((frame) => frame.t === 'interest', 0)

    web.send({ t: 'unsubscribe', desktopId, workspaceId: 'w1', conversationId: 'c2' })
    other.socket.send({ t: 'ping' })
    await other.socket.nextOf('pong')
    expect(await desktop.drain((frame) => frame.t === 'interest', 60)).toEqual([])

    await other.socket.close()
    expect(await desktop.nextOf('interest')).toEqual({
      t: 'interest',
      targets: [{ workspaceId: 'w2', conversationId: 'c1' }]
    })
  })

  it('sends the current interest again to a desktop that reconnects', async () => {
    const { desktopId, token, desktop, web } = await connected()
    web.send({ t: 'subscribe', desktopId, workspaceId: 'w1', conversationId: 'c1' })
    await desktop.nextOf('interest')
    await desktop.close()
    const again = await relay.onlineDesktop(token)
    expect(again.interest).toEqual({ t: 'interest', targets: [{ workspaceId: 'w1', conversationId: 'c1' }] })
  })
})
