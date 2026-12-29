import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaudeRemoteDone, ClaudeStartOptions, ClaudeStarted } from '@shared/types'
import { installFakeApi } from './test/fakeApi'

let seq = 0
let failStart: Error | null = null
const start = vi.fn(async (options: ClaudeStartOptions): Promise<ClaudeStarted> => {
  if (failStart) throw failStart
  return { id: `live-${++seq}`, messages: [], favorite: false, ...(options.resume ? { title: 'Resumed' } : {}) }
})
const close = vi.fn<(id: string) => Promise<void>>(() => Promise.resolve())
const remoteDone = vi.fn<(result: ClaudeRemoteDone) => void>()
const fake = installFakeApi({
  claude: { start, close, remoteDone, contextUsage: () => Promise.resolve(null) }
})

const { useStore } = await import('./store')
const { startClaudeReactions } = await import('./claudeReactions')
const { createConversation, createDormantConversation } = await import('@shared/claude/conversation')

const ROOT = '/repo'
const claude = () => useStore.getState().claude
const request = (extra: object) => fake.emit.claude.onRemoteRequest({ requestId: 'q1', root: ROOT, ...extra } as never)
const answered = () => vi.waitFor(() => expect(remoteDone).toHaveBeenCalledTimes(1))

let stop: () => void

beforeEach(() => {
  seq = 0
  failStart = null
  start.mockClear()
  close.mockClear()
  remoteDone.mockClear()
  useStore.setState({
    root: ROOT,
    claudeVisible: false,
    toasts: [],
    claude: { conversations: [], activeId: null, starting: false, renamingId: null }
  })
  stop = startClaudeReactions()
})

afterEach(() => stop())

describe('remote requests', () => {
  it('opens a new tab without taking the active one and answers with its id', async () => {
    const mine = createConversation(
      { id: 'mine', messages: [], favorite: false },
      { permissionMode: 'default', model: '' }
    )
    useStore.setState((s) => ({ claude: { ...s.claude, conversations: [mine], activeId: 'mine' } }))
    request({ kind: 'open', options: { model: 'opus' } })
    await answered()
    expect(remoteDone).toHaveBeenCalledWith({ requestId: 'q1', id: 'live-1' })
    expect(start).toHaveBeenCalledWith({ model: 'opus' })
    expect(claude().conversations.map((c) => c.id)).toEqual(['mine', 'live-1'])
    expect(claude().activeId).toBe('mine')
  })

  it('resuming a session already in a dormant tab wakes that tab instead of opening another', async () => {
    const restored = createDormantConversation({ sessionId: 's7', title: 'Old' }, 'dormant:1', {
      permissionMode: 'default',
      model: ''
    })
    useStore.setState((s) => ({ claude: { ...s.claude, conversations: [restored], activeId: 'dormant:1' } }))
    request({ kind: 'open', options: { resume: 's7' } })
    await answered()
    expect(remoteDone).toHaveBeenCalledWith({ requestId: 'q1', id: 'live-1' })
    expect(claude().conversations).toHaveLength(1)
    expect(start).toHaveBeenCalledWith(expect.objectContaining({ resume: 's7' }))
  })

  it('a failed start goes back to the device, without a toast here', async () => {
    failStart = new Error('boom')
    request({ kind: 'open', options: {} })
    await answered()
    expect(remoteDone).toHaveBeenCalledWith({ requestId: 'q1', id: null, error: 'boom' })
    expect(useStore.getState().toasts).toEqual([])
  })

  it('closes the tab it was asked to, and refuses another folder or an unknown tab', async () => {
    const tab = createConversation(
      { id: 'c1', messages: [], favorite: false },
      { permissionMode: 'default', model: '' }
    )
    useStore.setState((s) => ({ claude: { ...s.claude, conversations: [tab], activeId: 'c1' } }))
    request({ kind: 'close', id: 'c1' })
    await answered()
    expect(remoteDone).toHaveBeenLastCalledWith({ requestId: 'q1', id: 'c1' })
    expect(close).toHaveBeenCalledWith('c1')
    expect(claude().conversations).toEqual([])

    request({ kind: 'close', id: 'nope' })
    await vi.waitFor(() => expect(remoteDone).toHaveBeenCalledTimes(2))
    expect(remoteDone.mock.calls[1]?.[0]).toMatchObject({ id: null })

    fake.emit.claude.onRemoteRequest({ kind: 'open', requestId: 'q2', root: '/other', options: {} })
    await vi.waitFor(() => expect(remoteDone).toHaveBeenCalledTimes(3))
    expect(remoteDone.mock.calls[2]?.[0]).toMatchObject({ requestId: 'q2', id: null })
    expect(start).not.toHaveBeenCalled()
  })

  it('a dormant tab that fails to wake answers with an error instead of opening the session twice', async () => {
    failStart = new Error('resume failed')
    const restored = createDormantConversation({ sessionId: 's7', title: 'Old' }, 'dormant:1', {
      permissionMode: 'default',
      model: ''
    })
    useStore.setState((s) => ({ claude: { ...s.claude, conversations: [restored], activeId: 'dormant:1' } }))
    request({ kind: 'open', options: { resume: 's7' } })
    await answered()
    expect(remoteDone.mock.calls[0]?.[0]).toMatchObject({ requestId: 'q1', id: null })
    expect(start).toHaveBeenCalledTimes(1)
    expect(claude().conversations).toHaveLength(1)
  })

  it('a close that main refuses goes back to the device', async () => {
    close.mockRejectedValueOnce(new Error('still busy'))
    const tab = createConversation(
      { id: 'c1', messages: [], favorite: false },
      { permissionMode: 'default', model: '' }
    )
    useStore.setState((s) => ({ claude: { ...s.claude, conversations: [tab], activeId: 'c1' } }))
    request({ kind: 'close', id: 'c1' })
    await answered()
    expect(remoteDone).toHaveBeenCalledWith({ requestId: 'q1', id: null, error: 'still busy' })
    expect(useStore.getState().toasts).toEqual([])
  })
})
