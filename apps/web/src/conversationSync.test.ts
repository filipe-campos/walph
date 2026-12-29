import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { deferred } from '@ui/test/deferred'
import type { RemoteSnapshot } from '@shared/remote/types'
import { RpcError } from './remote/socket'
import { handleClaudeEvent, handleConversationRemoved } from './conversationEvents'
import { loadEarlier, resumeWatches, resyncConversations, suspendWatches, watchConversation } from './conversationSync'
import { conversationKey, get, set } from './store'
import { connected, conversation, desktop, installFakeLink, message, resetStore, settle } from './test/helpers'

const KEY = conversationKey('d1', 'w1', 'c1')
const snapshot = (uuids: string[], hasMore = false): RemoteSnapshot => ({
  conversation: conversation('c1', {}, uuids),
  hasMore
})
const uuidsOf = (): string[] => get().conversations[KEY]?.conversation?.messages.map((m) => m.uuid) ?? []

const stops: Array<() => void> = []
/** `watchConversation` that is stopped after the test (the watches are module state). */
const follow = (): (() => void) => {
  const stop = watchConversation('d1', 'w1', 'c1')
  stops.push(stop)
  return stop
}

beforeEach(() => {
  resetStore()
  connected(desktop('d1'))
})
afterEach(() => {
  for (const stop of stops.splice(0)) stop()
  resetStore()
})

describe('watchConversation', () => {
  it('subscribes first and drops the events that arrive before the snapshot, keeping the ones after it', async () => {
    const pending = deferred<RemoteSnapshot>()
    const link = installFakeLink({ snapshot: () => pending.promise })
    const stop = follow()
    await settle()
    expect(link.log).toEqual(['subscribe d1/w1/c1', 'rpc snapshot'])
    expect(get().conversations[KEY]?.status).toBe('loading')

    handleClaudeEvent('d1', 'w1', { type: 'message', id: 'c1', message: message('early') })
    pending.resolve(snapshot(['a', 'b']))
    await settle()
    expect(uuidsOf()).toEqual(['a', 'b'])
    expect(get().conversations[KEY]?.status).toBe('ready')

    handleClaudeEvent('d1', 'w1', { type: 'message', id: 'c1', message: message('late') })
    expect(uuidsOf()).toEqual(['a', 'b', 'late'])
    stop()
    expect(link.log.at(-1)).toBe('unsubscribe d1/w1/c1')
  })

  it('counts the screens following the same conversation', async () => {
    const link = installFakeLink({ snapshot: () => snapshot([]) })
    const first = follow()
    const second = follow()
    await settle()
    expect(link.log.filter((l) => l.startsWith('subscribe'))).toHaveLength(1)
    first()
    expect(link.log.some((l) => l.startsWith('unsubscribe'))).toBe(false)
    second()
    expect(link.log.at(-1)).toBe('unsubscribe d1/w1/c1')
  })

  it('waits for the connection: the hello that follows it reads the snapshot', async () => {
    const link = installFakeLink({ snapshot: () => snapshot(['a']) })
    set({ link: 'connecting' })
    follow()
    await settle()
    expect(link.argsOf('snapshot')).toHaveLength(0)
    set({ link: 'open' })
    resyncConversations()
    await settle()
    expect(uuidsOf()).toEqual(['a'])
  })

  it('reads again what is on screen and keeps the old content, marked stale, if that fails', async () => {
    let fail = false
    installFakeLink({
      snapshot: () => {
        if (fail) throw new RpcError({ code: 'timeout', message: '' })
        return snapshot(['a'])
      }
    })
    follow()
    await settle()
    fail = true
    resyncConversations('d1')
    await settle()
    expect(uuidsOf()).toEqual(['a'])
    expect(get().conversations[KEY]).toMatchObject({ status: 'ready', stale: true })
    fail = false
    resyncConversations('d1')
    await settle()
    expect(get().conversations[KEY]?.stale).toBe(false)
  })

  it('resyncs only the conversations of desktops that are online', async () => {
    const link = installFakeLink({ snapshot: () => snapshot([]) })
    follow()
    await settle()
    set({ desktops: [desktop('d1', false)] })
    resyncConversations()
    await settle()
    expect(link.argsOf('snapshot')).toHaveLength(1)
  })

  it('shows why a conversation could not be read', async () => {
    installFakeLink({
      snapshot: () => {
        throw new RpcError({ code: 'conversationGone', message: 'gone' })
      }
    })
    follow()
    await settle()
    expect(get().conversations[KEY]).toMatchObject({ status: 'error', failure: 'gone', conversation: null })
  })

  it('drops a conversation that is already shown when the desktop says it is gone', async () => {
    let gone = false
    installFakeLink({
      snapshot: () => {
        if (gone) throw new RpcError({ code: 'conversationGone', message: 'gone' })
        return snapshot(['a'])
      }
    })
    follow()
    await settle()
    expect(uuidsOf()).toEqual(['a'])
    gone = true
    resyncConversations('d1')
    await settle()
    expect(get().conversations[KEY]).toMatchObject({ status: 'error', failure: 'gone', conversation: null })
  })

  it('ignores the answer of a snapshot that a newer one replaced', async () => {
    const first = deferred<RemoteSnapshot>()
    const answers = [first.promise, Promise.resolve(snapshot(['new']))]
    installFakeLink({ snapshot: () => answers.shift() })
    follow()
    await settle()
    resyncConversations()
    await settle()
    first.resolve(snapshot(['old']))
    await settle()
    expect(uuidsOf()).toEqual(['new'])
  })
})

describe('events while a snapshot is awaited', () => {
  const permission = {
    kind: 'tool' as const,
    requestId: 'r1',
    toolName: 'Bash',
    input: { command: 'ls' },
    title: 'Run ls',
    canAlwaysAllow: false,
    canAllowInWorkspace: false
  }

  it('puts them on top of the conversation shown when the snapshot fails', async () => {
    let fail = false
    const pending = deferred<RemoteSnapshot>()
    installFakeLink({ snapshot: () => (fail ? pending.promise : snapshot(['a'])) })
    follow()
    await settle()
    fail = true
    resyncConversations()
    await settle()
    handleClaudeEvent('d1', 'w1', { type: 'message', id: 'c1', message: message('b') })
    handleClaudeEvent('d1', 'w1', { type: 'permission', id: 'c1', request: permission })
    handleClaudeEvent('d1', 'w1', { type: 'status', id: 'c1', status: 'working' })
    expect(uuidsOf()).toEqual(['a'])
    pending.reject(new RpcError({ code: 'timeout', message: '' }))
    await settle()
    const shown = get().conversations[KEY]?.conversation
    expect(uuidsOf()).toEqual(['a', 'b'])
    expect(shown?.permissions.map((p) => p.requestId)).toEqual(['r1'])
    expect(shown?.status).toBe('working')
  })

  it('keeps the text streamed before a read that then fails', async () => {
    const pending = deferred<RemoteSnapshot>()
    let fail = false
    installFakeLink({ snapshot: () => (fail ? pending.promise : snapshot(['a'])) })
    follow()
    await settle()
    handleClaudeEvent('d1', 'w1', { type: 'delta', id: 'c1', index: 0, kind: 'text', text: 'Hi' })
    fail = true
    resyncConversations()
    await settle()
    pending.reject(new RpcError({ code: 'timeout', message: '' }))
    await settle()
    expect(get().conversations[KEY]?.conversation?.streaming).toEqual([{ index: 0, kind: 'text', text: 'Hi' }])
  })

  it('keeps what a replaced request held, for the one that replaced it', async () => {
    const first = deferred<RemoteSnapshot>()
    const second = deferred<RemoteSnapshot>()
    let calls = 0
    installFakeLink({
      snapshot: () => (calls++ === 0 ? snapshot(['a']) : calls === 2 ? first.promise : second.promise)
    })
    follow()
    await settle()
    resyncConversations()
    await settle()
    handleClaudeEvent('d1', 'w1', { type: 'message', id: 'c1', message: message('b') })
    resyncConversations()
    await settle()
    handleClaudeEvent('d1', 'w1', { type: 'message', id: 'c1', message: message('c') })
    first.resolve(snapshot(['old']))
    second.reject(new RpcError({ code: 'unexpected', message: '' }))
    await settle()
    expect(uuidsOf()).toEqual(['a', 'b', 'c'])
  })
})

describe('a failed read of a conversation that is shown', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('is retried with a growing delay that stops at a cap, and stops once it succeeds', async () => {
    let fail = true
    let calls = 0
    installFakeLink({
      snapshot: () => {
        calls++
        if (calls > 1 && fail) throw new RpcError({ code: 'timeout', message: '' })
        return snapshot(['a'])
      }
    })
    follow()
    await vi.advanceTimersByTimeAsync(0)
    expect(calls).toBe(1)
    resyncConversations()
    await vi.advanceTimersByTimeAsync(0)
    expect(calls).toBe(2)
    await vi.advanceTimersByTimeAsync(1_900)
    expect(calls).toBe(2)
    await vi.advanceTimersByTimeAsync(200)
    expect(calls).toBe(3)
    await vi.advanceTimersByTimeAsync(4_100)
    expect(calls).toBe(4)
    // 2, 4, 8, 16 then 30 s: the delay never grows past the cap.
    await vi.advanceTimersByTimeAsync(8_100 + 16_100)
    expect(calls).toBe(6)
    await vi.advanceTimersByTimeAsync(30_100)
    expect(calls).toBe(7)
    await vi.advanceTimersByTimeAsync(30_100)
    expect(calls).toBe(8)
    fail = false
    await vi.advanceTimersByTimeAsync(30_100)
    expect(get().conversations[KEY]?.stale).toBe(false)
    const done = calls
    await vi.advanceTimersByTimeAsync(120_000)
    expect(calls).toBe(done)
  })

  it('is not retried once the screen stops following it', async () => {
    let calls = 0
    installFakeLink({
      snapshot: () => {
        if (++calls > 1) throw new RpcError({ code: 'timeout', message: '' })
        return snapshot(['a'])
      }
    })
    const stop = follow()
    await vi.advanceTimersByTimeAsync(0)
    resyncConversations()
    await vi.advanceTimersByTimeAsync(0)
    stop()
    await vi.advanceTimersByTimeAsync(120_000)
    expect(calls).toBe(2)
  })

  it('is not retried when the desktop is offline: it is read again when it comes back', async () => {
    let calls = 0
    installFakeLink({
      snapshot: () => {
        if (++calls > 1) throw new RpcError({ code: 'desktopOffline', message: '' })
        return snapshot(['a'])
      }
    })
    follow()
    await vi.advanceTimersByTimeAsync(0)
    resyncConversations()
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(120_000)
    expect(calls).toBe(2)
    expect(get().conversations[KEY]?.stale).toBe(true)
  })
})

describe('a hidden page', () => {
  it('stops following what is on screen and follows and reads it again when shown', async () => {
    const link = installFakeLink({ snapshot: () => snapshot(['a']) })
    follow()
    await settle()
    link.log.length = 0
    suspendWatches()
    expect(link.log).toEqual(['unsubscribe d1/w1/c1'])
    resyncConversations()
    await settle()
    expect(link.argsOf('snapshot')).toHaveLength(1)
    resumeWatches()
    await settle()
    expect(link.log).toEqual(['unsubscribe d1/w1/c1', 'subscribe d1/w1/c1', 'rpc snapshot'])
    resumeWatches()
    await settle()
    expect(link.argsOf('snapshot')).toHaveLength(2)
  })

  it('does not follow a conversation opened while hidden until it is shown', async () => {
    const link = installFakeLink({ snapshot: () => snapshot(['a']) })
    set({ visible: false })
    follow()
    await settle()
    expect(link.log).toEqual([])
    set({ visible: true })
    resumeWatches()
    await settle()
    expect(link.log).toEqual(['subscribe d1/w1/c1', 'rpc snapshot'])
    expect(uuidsOf()).toEqual(['a'])
  })

  it('leaves the unsubscribe to the stop once it is hidden (no second one)', async () => {
    const link = installFakeLink({ snapshot: () => snapshot([]) })
    const stop = follow()
    await settle()
    suspendWatches()
    stop()
    expect(link.log.filter((l) => l.startsWith('unsubscribe'))).toHaveLength(1)
  })
})

describe('loadEarlier', () => {
  it('puts the older page before the messages and shifts the notes', async () => {
    const link = installFakeLink({
      snapshot: () => ({
        conversation: {
          ...conversation('c1', {}, ['c', 'd']),
          notes: [{ key: 'n', at: 1, kind: 'commandOutput' as const, text: 'x', timestamp: 1 }]
        },
        hasMore: true
      }),
      history: () => ({ messages: [message('a'), message('b')], hasMore: false })
    })
    follow()
    await settle()
    await loadEarlier('d1', 'w1', 'c1')
    expect(link.argsOf('history')).toEqual([['w1', 'c1', 'c']])
    expect(uuidsOf()).toEqual(['a', 'b', 'c', 'd'])
    expect(get().conversations[KEY]?.conversation?.notes[0]?.at).toBe(3)
    expect(get().conversations[KEY]).toMatchObject({ hasMore: false, loadingMore: false })
  })

  it('drops a page that a newer snapshot made stale', async () => {
    const page = deferred<{ messages: ReturnType<typeof message>[]; hasMore: boolean }>()
    installFakeLink({ snapshot: () => snapshot(['c', 'd'], true), history: () => page.promise })
    follow()
    await settle()
    const loading = loadEarlier('d1', 'w1', 'c1')
    await settle()
    expect(get().conversations[KEY]?.loadingMore).toBe(true)
    handleClaudeEvent('d1', 'w1', { type: 'message', id: 'c1', message: message('e') })
    set((s) => {
      const entry = s.conversations[KEY]
      return entry?.conversation
        ? { conversations: { [KEY]: { ...entry, conversation: { ...entry.conversation, messages: [message('x')] } } } }
        : s
    })
    page.resolve({ messages: [message('a')], hasMore: false })
    await loading
    expect(uuidsOf()).toEqual(['x'])
    expect(get().conversations[KEY]?.loadingMore).toBe(false)
  })

  it('does nothing without older messages or while a page is loading', async () => {
    const link = installFakeLink({ snapshot: () => snapshot(['c']) })
    follow()
    await settle()
    await loadEarlier('d1', 'w1', 'c1')
    expect(link.argsOf('history')).toHaveLength(0)
  })
})

describe('events of a followed conversation', () => {
  it('applies the text deltas of a block once per frame, as one text', async () => {
    installFakeLink({ snapshot: () => snapshot(['a']) })
    follow()
    await settle()
    handleClaudeEvent('d1', 'w1', { type: 'delta', id: 'c1', index: 0, kind: 'text', text: 'Hel' })
    handleClaudeEvent('d1', 'w1', { type: 'delta', id: 'c1', index: 0, kind: 'text', text: 'lo' })
    expect(get().conversations[KEY]?.conversation?.streaming).toEqual([])
    await new Promise((resolve) => setTimeout(resolve, 150))
    expect(get().conversations[KEY]?.conversation?.streaming).toEqual([{ index: 0, kind: 'text', text: 'Hello' }])
  })

  it('applies the pending deltas before the event that follows them', async () => {
    installFakeLink({ snapshot: () => snapshot(['a']) })
    follow()
    await settle()
    handleClaudeEvent('d1', 'w1', { type: 'delta', id: 'c1', index: 0, kind: 'text', text: 'Hi' })
    handleClaudeEvent('d1', 'w1', { type: 'status', id: 'c1', status: 'idle' })
    // The turn ended without the final message: the text already shown becomes a message instead of vanishing.
    expect(uuidsOf()).toHaveLength(2)
    expect(get().conversations[KEY]?.conversation?.streaming).toEqual([])
  })

  it('ignores events of conversations nobody follows', () => {
    handleClaudeEvent('d1', 'w1', { type: 'message', id: 'c9', message: message('m') })
    expect(get().conversations).toEqual({})
  })

  it('forgets a removed conversation and leaves its screen for the workspace', async () => {
    installFakeLink({ snapshot: () => snapshot(['a']) })
    follow()
    await settle()
    set({ route: { name: 'conversation', desktopId: 'd1', workspaceId: 'w1', conversationId: 'c1' } })
    handleConversationRemoved('d1', 'w1', 'c1')
    expect(get().conversations[KEY]).toBeUndefined()
    expect(get().route).toEqual({ name: 'workspace', desktopId: 'd1', workspaceId: 'w1' })
    expect(get().toasts).toHaveLength(1)
  })
})
