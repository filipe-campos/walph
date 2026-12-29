import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { REMOTE_HTTP } from '@shared/remote/http'
import { eventually, TestRelay } from './testing/relay'
import type { TestSocket } from './testing/socket'

const subscription = (name: string) => ({
  endpoint: `https://push.example.com/${name}`,
  keys: { p256dh: `${name}-p256dh`, auth: `${name}-auth` }
})

let relay: TestRelay
let desktopId: string
let desktop: TestSocket
let phone: { deviceId: string; cookie: string }

beforeEach(async () => {
  relay = await TestRelay.start()
  const registered = await relay.register()
  desktopId = registered.desktopId
  desktop = (await relay.onlineDesktop(registered.token)).socket
  phone = await relay.pair(registered.token, 'Phone')
  await relay.pair(registered.token, 'Without push')
  await relay.request('POST', REMOTE_HTTP.pushSubscription, { cookie: phone.cookie, body: subscription('phone') })
})

afterEach(async () => {
  await relay.stop()
})

describe('push', () => {
  it('sends a notification to every subscribed device, linking the conversation', async () => {
    desktop.send({
      t: 'push',
      push: {
        tag: 'attention:c/1',
        title: 'Claude needs you',
        body: 'Allow Bash?',
        target: { workspaceId: 'w 1', conversationId: 'c/1' }
      }
    })
    await eventually(() => expect(relay.pushes).toHaveLength(1))
    expect(relay.pushes[0]).toEqual({
      subscription: subscription('phone'),
      payload: {
        tag: `${desktopId}:attention:c/1`,
        title: 'Claude needs you',
        body: 'Allow Bash?',
        url: `/d/${desktopId}/w/w%201/c/c%2F1`
      },
      options: { urgency: 'high', ttlSeconds: 3600 }
    })
  })

  it('skips a device that already follows the conversation on an open socket', async () => {
    const target = { workspaceId: 'w1', conversationId: 'c1' }
    const { socket: web } = await relay.connectWeb(phone.cookie)
    web.send({ t: 'subscribe', desktopId, ...target })
    await desktop.nextOf('interest')
    desktop.send({ t: 'push', push: { tag: 'w1:c1', title: 'T', body: 'B', target } })
    desktop.send({
      t: 'push',
      push: { tag: 'w1:c2', title: 'T', body: 'B', target: { ...target, conversationId: 'c2' } }
    })
    await eventually(() => expect(relay.pushes).toHaveLength(1))
    expect(relay.pushes[0]?.payload.tag).toBe(`${desktopId}:w1:c2`)
  })

  it('drops a subscription the push service no longer knows', async () => {
    relay.pushStatus = 410
    desktop.send({
      t: 'push',
      push: { tag: 'x', title: 'T', body: 'B', target: { workspaceId: 'w', conversationId: 'x' } }
    })
    await eventually(async () => {
      const me = await relay.request('GET', REMOTE_HTTP.me, { cookie: phone.cookie })
      expect(await me.json()).toMatchObject({ push: false })
    })
    desktop.send({
      t: 'push',
      push: { tag: 'y', title: 'T', body: 'B', target: { workspaceId: 'w', conversationId: 'y' } }
    })
    desktop.send({ t: 'ping' })
    await desktop.nextOf('pong')
    expect(relay.pushes).toHaveLength(1)
  })

  it('keeps the relay working when the push service fails', async () => {
    relay.pushStatus = 500
    desktop.send({
      t: 'push',
      push: { tag: 'x', title: 'T', body: 'B', target: { workspaceId: 'w', conversationId: 'x' } }
    })
    await eventually(() => expect(relay.pushes).toHaveLength(1))
    desktop.send({ t: 'ping' })
    expect(await desktop.nextOf('pong')).toEqual({ t: 'pong' })
    expect(await (await relay.request('GET', REMOTE_HTTP.me, { cookie: phone.cookie })).json()).toMatchObject({
      push: true
    })
  })
})
