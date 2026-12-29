import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { WebContents } from 'electron'
import type { ClaudeRemoteRequest } from '@shared/types'

const queued: Array<{ wc: WebContents; request: ClaudeRemoteRequest; onDrop: () => void; onDeliver: () => void }> = []
const resets = new Map<WebContents, () => void>()
const destroys = new Map<WebContents, () => void>()
const cancelled: string[] = []
const live = new Set<string>()

vi.mock('../window/viewDelivery', () => ({
  queueRemoteRequest: (
    wc: WebContents,
    request: ClaudeRemoteRequest,
    hooks: { onDrop: () => void; onDeliver: () => void }
  ) => queued.push({ wc, request, ...hooks }),
  cancelRemoteRequest: (_wc: WebContents, requestId: string) => cancelled.push(requestId)
}))
vi.mock('../window/viewLifecycle', () => ({
  onViewReset: (wc: WebContents, _key: string, cb: () => void) => resets.set(wc, cb),
  onViewDestroyed: (wc: WebContents, _key: string, cb: () => void) => destroys.set(wc, cb)
}))
vi.mock('./registry', () => ({
  findConversation: (_wc: WebContents, id: string) => (live.has(id) ? { isOpen: true } : undefined)
}))

const { requestFromView, settleRemoteRequest } = await import('./remoteRequests')

const wc = { id: 1 } as unknown as WebContents
const other = { id: 2 } as unknown as WebContents

beforeEach(() => {
  queued.length = 0
  resets.clear()
  live.clear()
})

describe('requestFromView', () => {
  it('resolves with the conversation the view opened', async () => {
    const pending = requestFromView(wc, { kind: 'open', root: '/r', options: {} }, 1000)
    const { request } = queued[0]
    live.add('c1')
    settleRemoteRequest(other, { requestId: request.requestId, id: 'c1' })
    settleRemoteRequest(wc, { requestId: request.requestId, id: 'c1' })
    await expect(pending).resolves.toBe('c1')
  })

  it('rejects with the view error, a tab that is not live, a drop, a reset and the deadline', async () => {
    const failed = requestFromView(wc, { kind: 'open', root: '/r', options: {} }, 1000)
    settleRemoteRequest(wc, { requestId: queued[0].request.requestId, id: null, error: 'Nope' })
    await expect(failed).rejects.toThrow('Nope')

    const ghost = requestFromView(wc, { kind: 'open', root: '/r', options: {} }, 1000)
    settleRemoteRequest(wc, { requestId: queued[1].request.requestId, id: 'gone' })
    await expect(ghost).rejects.toThrow()

    const dropped = requestFromView(wc, { kind: 'close', root: '/r', id: 'c1' }, 1000)
    queued[2].onDrop()
    await expect(dropped).rejects.toThrow()

    // A navigation before delivery (a view loading in the background) keeps the request; after delivery it fails it.
    const reset = requestFromView(wc, { kind: 'close', root: '/r', id: 'c1' }, 1000)
    resets.get(wc)?.()
    queued[3]?.onDeliver()
    resets.get(wc)?.()
    await expect(reset).rejects.toThrow()

    const destroyed = requestFromView(wc, { kind: 'close', root: '/r', id: 'c1' }, 1000)
    destroys.get(wc)?.()
    await expect(destroyed).rejects.toThrow()

    vi.useFakeTimers()
    const late = requestFromView(wc, { kind: 'close', root: '/r', id: 'c1' }, 1000)
    vi.advanceTimersByTime(1001)
    await expect(late).rejects.toThrow()
    expect(cancelled).toEqual([queued.at(-1)?.request.requestId])
    vi.useRealTimers()
  })

  it('ignores malformed answers', async () => {
    const pending = requestFromView(wc, { kind: 'close', root: '/r', id: 'c1' }, 1000)
    settleRemoteRequest(wc, 'x')
    settleRemoteRequest(wc, { requestId: queued[0].request.requestId, id: 42 })
    settleRemoteRequest(wc, { requestId: queued[0].request.requestId, id: 'c1' })
    await expect(pending).resolves.toBe('c1')
  })

  it('the device never gets the raw detail of an unexpected failure', async () => {
    const failed = requestFromView(wc, { kind: 'open', root: '/r', options: {} }, 1000)
    settleRemoteRequest(wc, {
      requestId: queued[0].request.requestId,
      id: null,
      error: 'Erro inesperado: ENOENT /Users/me'
    })
    await expect(failed).rejects.toThrow('Não foi possível abrir a sessão no computador.')
  })
})
