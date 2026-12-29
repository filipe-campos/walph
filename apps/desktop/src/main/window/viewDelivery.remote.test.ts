import type { WebContents } from 'electron'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaudeRemoteRequest } from '@shared/types'
import type * as ViewDelivery from './viewDelivery'

const sent: Array<[string, unknown]> = []
const roots = new Map<object, string | null>()

vi.mock('./send', () => ({
  send: (_wc: unknown, channel: string, payload: unknown) => sent.push([channel, payload])
}))
vi.mock('./evictionGuards', () => ({ registerEvictionGuard: vi.fn() }))
vi.mock('./windowState', () => ({
  workspaceOf: (wc: object) => (roots.has(wc) ? { root: roots.get(wc) } : null)
}))

const crashes = new Map<object, () => void>()
const fakeWc = (root: string | null, destroyed = false): WebContents => {
  const wc = {
    isDestroyed: () => destroyed,
    on: (_event: string, cb: () => void) => crashes.set(wc, cb)
  }
  roots.set(wc, root)
  return wc as unknown as WebContents
}

const open = (requestId: string, root = '/repo'): ClaudeRemoteRequest => ({
  kind: 'open',
  requestId,
  root,
  options: {}
})
const tick = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))
const hooks = (onDrop = vi.fn(), onDeliver = vi.fn()) => ({ onDrop, onDeliver })

describe('remote requests to a view', () => {
  let mod: typeof ViewDelivery

  beforeEach(async () => {
    sent.length = 0
    vi.resetModules()
    mod = await import('./viewDelivery')
  })

  it('waits for the renderer and the folder, then delivers every request in order', async () => {
    const wc = fakeWc('/repo')
    const dropped = vi.fn()
    const delivered = vi.fn()
    mod.queueRemoteRequest(wc, open('a'), hooks(dropped, delivered))
    mod.queueRemoteRequest(wc, open('b'), hooks(dropped, delivered))
    // A view loading in the background navigates once before it is ready: the queue survives it.
    mod.viewNavigated(wc)
    mod.flushQueuedCommand(wc)
    await tick()
    expect(sent).toEqual([])
    mod.markFolderOpened(wc)
    expect(delivered).toHaveBeenCalledTimes(2)
    await tick()
    expect(sent.map(([channel, r]) => [channel, (r as ClaudeRemoteRequest).requestId])).toEqual([
      ['claude:remoteRequest', 'a'],
      ['claude:remoteRequest', 'b']
    ])
    expect(dropped).not.toHaveBeenCalled()
  })

  it('a request for another folder waits; a folder change, a failed open or a crash drop it; a cancel forgets it', async () => {
    const wc = fakeWc('/repo')
    const other = vi.fn()
    mod.queueRemoteRequest(wc, open('x', '/other'), hooks(other))
    mod.flushQueuedCommand(wc)
    mod.markFolderOpened(wc)
    await tick()
    expect(sent).toEqual([])
    mod.folderChanged(wc, '/repo', '/third')
    expect(other).toHaveBeenCalledTimes(1)

    const failedOpen = vi.fn()
    mod.queueRemoteRequest(wc, open('y', '/third'), hooks(failedOpen))
    mod.dropQueuedStart(wc, '/third')
    expect(failedOpen).toHaveBeenCalledTimes(1)

    const cancelled = vi.fn()
    mod.queueRemoteRequest(wc, open('z', '/third'), hooks(cancelled))
    mod.cancelRemoteRequest(wc, 'z')
    mod.folderChanged(wc, '/third', '/fourth')
    expect(cancelled).not.toHaveBeenCalled()

    const crash = vi.fn()
    mod.queueRemoteRequest(wc, open('w', '/fourth'), hooks(crash))
    crashes.get(wc)?.()
    expect(crash).toHaveBeenCalledTimes(1)
  })

  it('a destroyed view drops the request right away', () => {
    const dropped = vi.fn()
    mod.queueRemoteRequest(fakeWc('/repo', true), open('a'), hooks(dropped))
    expect(dropped).toHaveBeenCalledTimes(1)
  })
})
