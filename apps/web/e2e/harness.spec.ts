// The harness on its own, with no browser: a web client built from the relay protocol talks to the fake desktop
// through the real relay.
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { WebSocket } from 'ws'
import { FakeDesktop, WORKSPACE_ID } from './support/fakeDesktop'
import { startRelay, type TestRelay } from './support/relay'

type Frame = Record<string, unknown>

/** The next frame matching `match` that no earlier call took. */
function frameReader(ws: WebSocket): (match: (frame: Frame) => boolean) => Promise<Frame> {
  const queue: Frame[] = []
  const waiting: Array<{ match: (frame: Frame) => boolean; resolve: (frame: Frame) => void }> = []
  ws.on('message', (data) => {
    const frame = JSON.parse(String(data)) as Frame
    const at = waiting.findIndex((w) => w.match(frame))
    const waiter = at >= 0 ? waiting.splice(at, 1)[0] : undefined
    if (waiter) waiter.resolve(frame)
    else queue.push(frame)
  })
  return (match) => {
    const at = queue.findIndex(match)
    const queued = at >= 0 ? queue.splice(at, 1)[0] : undefined
    if (queued) return Promise.resolve(queued)
    return new Promise((resolve) => waiting.push({ match, resolve }))
  }
}

const ofType = (t: string) => (frame: Frame) => frame.t === t

test.describe('harness', () => {
  let webRoot: string
  let relay: TestRelay
  let desktop: FakeDesktop

  test.beforeAll(async () => {
    webRoot = await mkdtemp(join(tmpdir(), 'walph-web-e2e-root-'))
    await writeFile(join(webRoot, 'index.html'), '<!doctype html><title>harness</title>')
    relay = await startRelay({ webRoot })
    desktop = await FakeDesktop.start(relay)
  })

  test.afterAll(async () => {
    await desktop.stop()
    await relay.stop()
    await rm(webRoot, { recursive: true, force: true })
  })

  test('routes calls, interest and events between a paired web client and the fake desktop', async () => {
    const { code } = await desktop.pairingUrl()
    const response = await fetch(`${relay.url}/api/pairings/redeem`, {
      method: 'POST',
      headers: {
        origin: relay.url,
        'content-type': 'application/json',
        'x-forwarded-for': relay.nextClientAddress()
      },
      body: JSON.stringify({ code, deviceName: 'Harness' })
    })
    expect(response.status).toBe(200)
    const cookie = response.headers.getSetCookie()[0]?.split(';')[0] ?? ''
    expect(cookie).not.toBe('')

    const web = new WebSocket(`${relay.url.replace(/^http/, 'ws')}/ws/web`, { headers: { cookie, origin: relay.url } })
    const next = frameReader(web)
    try {
      const hello = await next(ofType('hello'))
      expect(hello.desktops).toEqual([expect.objectContaining({ id: desktop.desktopId, online: true })])

      web.send(JSON.stringify({ t: 'rpc', rpcId: 'r1', desktopId: desktop.desktopId, method: 'workspaces', args: [] }))
      const workspaces = await next((f) => f.t === 'result' && f.rpcId === 'r1')
      expect(workspaces).toMatchObject({ ok: true, value: [{ id: WORKSPACE_ID, name: 'demo' }] })

      web.send(
        JSON.stringify({
          t: 'rpc',
          rpcId: 'r2',
          desktopId: desktop.desktopId,
          method: 'snapshot',
          args: [WORKSPACE_ID, 'c1']
        })
      )
      const snapshot = await next((f) => f.t === 'result' && f.rpcId === 'r2')
      expect(snapshot).toMatchObject({ ok: true, value: { hasMore: false, conversation: { id: 'c1' } } })
      expect(desktop.callsOf('snapshot')).toHaveLength(1)

      web.send(
        JSON.stringify({
          t: 'rpc',
          rpcId: 'r3',
          desktopId: desktop.desktopId,
          method: 'snapshot',
          args: [WORKSPACE_ID, 'nope']
        })
      )
      expect(await next((f) => f.t === 'result' && f.rpcId === 'r3')).toMatchObject({
        ok: false,
        error: { code: 'conversationGone' }
      })

      web.send(
        JSON.stringify({
          t: 'subscribe',
          desktopId: desktop.desktopId,
          workspaceId: WORKSPACE_ID,
          conversationId: 'c1'
        })
      )
      await expect.poll(() => desktop.interest).toEqual([{ workspaceId: WORKSPACE_ID, conversationId: 'c1' }])

      desktop.emitClaude(WORKSPACE_ID, { type: 'delta', id: 'c1', index: 0, kind: 'text', text: 'hi' })
      const event = await next(ofType('event'))
      expect(event).toMatchObject({
        desktopId: desktop.desktopId,
        event: { type: 'claude', workspaceId: WORKSPACE_ID, event: { type: 'delta', text: 'hi' } }
      })

      await desktop.disconnect()
      const offline = await next((f) => f.t === 'desktops')
      expect(offline.desktops).toEqual([expect.objectContaining({ id: desktop.desktopId, online: false })])
      await desktop.reconnect()
      const online = await next((f) => f.t === 'desktops')
      expect(online.desktops).toEqual([expect.objectContaining({ id: desktop.desktopId, online: true })])
    } finally {
      web.close()
    }
  })
})
