import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RemoteDesktop } from '@shared/remote/types'
import type { SocketListeners } from './remote/socket'
import { startConnection, stopConnection } from './connectionActions'
import { watchConversation } from './conversationSync'
import { loadProjectFiles } from './projectFiles'
import { conversationKey, get, set } from './store'
import { conversation, desktop, installFakeLink, resetStore, settle, workspace, type FakeLink } from './test/helpers'

const KEY = conversationKey('d1', 'w1', 'c1')
let listeners: SocketListeners
let link: FakeLink
const stops: Array<() => void> = []

function start(handlers: Parameters<typeof installFakeLink>[0] = {}): void {
  link = installFakeLink(handlers)
  startConnection((l) => {
    listeners = l
    return link
  })
}

const hello = (desktops: RemoteDesktop[]): void => listeners.onHello({ deviceId: 'dev', deviceName: 'Phone', desktops })

beforeEach(() => {
  resetStore()
  set({
    boot: 'ready',
    device: { id: 'dev', name: 'Phone', createdAt: 0, lastSeenAt: null, online: true, push: false }
  })
})
afterEach(() => {
  for (const stop of stops.splice(0)) stop()
  resetStore()
})

describe('connection events', () => {
  it('loads the workspaces of every online desktop when the socket says hello', async () => {
    start({ workspaces: () => [workspace('w1')] })
    listeners.onState('open')
    hello([desktop('d1'), desktop('d2', false)])
    await settle()
    expect(link.calls.map((c) => c.desktopId)).toEqual(['d1'])
    expect(get().link).toBe('open')
    expect(get().workspaces['d1']).toMatchObject({ status: 'ready', list: [{ id: 'w1' }] })
    expect(get().workspaces['d2']).toBeUndefined()
  })

  it('reads again the conversations on screen after a reconnection (a new hello)', async () => {
    start({ workspaces: () => [], snapshot: () => ({ conversation: conversation('c1', {}, ['a']), hasMore: false }) })
    listeners.onState('open')
    hello([desktop('d1')])
    stops.push(watchConversation('d1', 'w1', 'c1'))
    await settle()
    expect(link.argsOf('snapshot')).toHaveLength(1)
    listeners.onState('closed')
    listeners.onState('open')
    hello([desktop('d1')])
    await settle()
    expect(link.argsOf('snapshot')).toHaveLength(2)
    expect(get().conversations[KEY]?.status).toBe('ready')
  })

  it('refreshes a desktop that comes back online, and only that one', async () => {
    start({
      workspaces: () => [workspace('w1')],
      snapshot: () => ({ conversation: conversation('c1'), hasMore: false })
    })
    listeners.onState('open')
    hello([desktop('d1', false), desktop('d2')])
    stops.push(watchConversation('d1', 'w1', 'c1'))
    await settle()
    link.calls.length = 0
    listeners.onDesktops([desktop('d1'), desktop('d2')])
    await settle()
    expect(link.calls.map((c) => `${c.desktopId} ${c.method}`).sort()).toEqual(['d1 snapshot', 'd1 workspaces'])
    expect(get().desktops.every((d) => d.online)).toBe(true)
  })

  it('reads a desktop again when it reconnected without ever showing as offline (a new connectedAt)', async () => {
    start({
      workspaces: () => [workspace('w1')],
      snapshot: () => ({ conversation: conversation('c1'), hasMore: false })
    })
    listeners.onState('open')
    hello([desktop('d1', true, 100), desktop('d2', true, 100)])
    stops.push(watchConversation('d1', 'w1', 'c1'))
    await settle()
    link.calls.length = 0
    listeners.onDesktops([desktop('d1', true, 100), desktop('d2', true, 100)])
    await settle()
    expect(link.calls).toEqual([])
    listeners.onDesktops([desktop('d1', true, 300), desktop('d2', true, 100)])
    await settle()
    expect(link.calls.map((c) => `${c.desktopId} ${c.method}`).sort()).toEqual(['d1 snapshot', 'd1 workspaces'])
  })

  it('forgets the file lists of a desktop that reconnected, and only of that one', async () => {
    start({ workspaces: () => [workspace('w1')], projectFiles: () => ({ files: ['a.ts'], truncated: false }) })
    listeners.onState('open')
    hello([desktop('d1', true, 100), desktop('d2', true, 100)])
    await settle()
    await loadProjectFiles({ desktopId: 'd1', workspaceId: 'w1' })
    await loadProjectFiles({ desktopId: 'd2', workspaceId: 'w1' })
    listeners.onDesktops([desktop('d1', true, 300), desktop('d2', true, 100)])
    await settle()
    await loadProjectFiles({ desktopId: 'd1', workspaceId: 'w1' })
    await loadProjectFiles({ desktopId: 'd2', workspaceId: 'w1' })
    expect(link.calls.filter((c) => c.method === 'projectFiles').map((c) => c.desktopId)).toEqual(['d1', 'd2', 'd1'])
  })

  it('forgets the workspaces of a desktop that was unregistered', async () => {
    start({ workspaces: () => [workspace('w1')] })
    hello([desktop('d1'), desktop('d2')])
    await settle()
    listeners.onDesktops([desktop('d2')])
    expect(Object.keys(get().workspaces)).toEqual(['d2'])
  })

  it('replaces the workspace list with the one of a workspaces event', async () => {
    start({ workspaces: () => [workspace('old')] })
    hello([desktop('d1')])
    await settle()
    listeners.onEvent('d1', { type: 'workspaces', workspaces: [workspace('new', { unread: 2 })] })
    expect(get().workspaces['d1']?.list.map((w) => w.id)).toEqual(['new'])
  })

  it('does not let a slow list overwrite a newer event', async () => {
    let answer: (value: unknown) => void = () => undefined
    start({ workspaces: () => new Promise((resolve) => (answer = resolve)) })
    hello([desktop('d1')])
    await settle()
    listeners.onEvent('d1', { type: 'workspaces', workspaces: [workspace('fresh')] })
    answer([workspace('stale')])
    await settle()
    expect(get().workspaces['d1']?.list.map((w) => w.id)).toEqual(['fresh'])
  })

  it('keeps the list it had when a refresh fails, and reports an error for one never loaded', async () => {
    let fail = false
    start({
      workspaces: () => {
        if (fail) throw new Error('boom')
        return [workspace('w1')]
      }
    })
    fail = true
    hello([desktop('d1')])
    await settle()
    expect(get().workspaces['d1']?.status).toBe('error')
    fail = false
    hello([desktop('d1')])
    await settle()
    fail = true
    hello([desktop('d1')])
    await settle()
    expect(get().workspaces['d1']).toMatchObject({ status: 'ready', list: [{ id: 'w1' }] })
  })
})

describe('session end', () => {
  it('forgets everything but the preferences when the device is revoked', () => {
    start()
    hello([desktop('d1')])
    set({ language: 'en' })
    stopConnection('unpaired')
    expect(get()).toMatchObject({ boot: 'unpaired', device: null, desktops: [], language: 'en' })
    expect(link.stop).toHaveBeenCalled()
  })

  it('asks whether the browser is still paired when the socket closes', async () => {
    const http = await import('./remote/http')
    const spy = vi.spyOn(http, 'currentDevice').mockResolvedValue(null)
    start()
    listeners.onState('closed')
    await settle()
    expect(spy).toHaveBeenCalled()
    expect(get().boot).toBe('unpaired')
  })
})
