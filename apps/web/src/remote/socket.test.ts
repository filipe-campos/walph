import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { REMOTE_HEARTBEAT_MS } from '@shared/remote/protocol'
import { RelaySocket, RpcError, socketUrl, type SocketListeners } from './socket'
import { desktopClient } from './desktopClient'

type Listener = (event: { data?: unknown }) => void

/** How long a dead link takes to report that the socket closed. */
const SLOW_CLOSE_MS = 60_000

class FakeSocket {
  static instances: FakeSocket[] = []
  readyState: number = WebSocket.CONNECTING
  sent: Array<Record<string, unknown>> = []
  closeCalls = 0
  private listeners = new Map<string, Listener[]>()
  constructor(readonly url: string) {
    FakeSocket.instances.push(this)
  }
  addEventListener(type: string, listener: Listener): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener])
  }
  send(data: string): void {
    this.sent.push(JSON.parse(data))
  }
  /** Closing from this side: the event comes late, like on a link that stopped answering. */
  close(): void {
    this.closeCalls++
    this.readyState = WebSocket.CLOSING
    setTimeout(() => this.lose(), SLOW_CLOSE_MS)
  }
  /** The network reports the socket closed. */
  lose(): void {
    this.readyState = WebSocket.CLOSED
    this.fire('close')
  }
  fire(type: string, event: { data?: unknown } = {}): void {
    for (const l of this.listeners.get(type) ?? []) l(event)
  }
  open(): void {
    this.readyState = WebSocket.OPEN
    this.fire('open')
  }
  receive(frame: unknown): void {
    this.fire('message', { data: JSON.stringify(frame) })
  }
}

const listeners = (): SocketListeners & { states: string[] } => {
  const states: string[] = []
  return { states, onState: (s) => states.push(s), onHello: vi.fn(), onDesktops: vi.fn(), onEvent: vi.fn() }
}

const make = (l: SocketListeners): RelaySocket =>
  new RelaySocket('wss://x/ws/web', l, (url) => new FakeSocket(url) as unknown as WebSocket)

beforeEach(() => {
  FakeSocket.instances = []
  vi.useFakeTimers()
})
afterEach(() => vi.useRealTimers())

describe('socketUrl', () => {
  it('follows the page scheme', () => {
    expect(socketUrl({ protocol: 'https:', host: 'a.b' })).toBe('wss://a.b/ws/web')
    expect(socketUrl({ protocol: 'http:', host: 'localhost:8080' })).toBe('ws://localhost:8080/ws/web')
  })
})

describe('RelaySocket', () => {
  it('resolves and rejects rpc calls by id and routes hello, desktops and events', async () => {
    const l = listeners()
    const socket = make(l)
    socket.start()
    const fake = FakeSocket.instances[0]
    fake.open()
    const api = desktopClient(socket, 'd1')
    const ok = api.workspaces()
    const failing = api.interrupt('w', 'c')
    const [first, second] = fake.sent
    expect(first).toMatchObject({ t: 'rpc', desktopId: 'd1', method: 'workspaces', args: [] })
    expect(second).toMatchObject({ method: 'interrupt', args: ['w', 'c'] })
    fake.receive({ t: 'result', rpcId: first.rpcId, ok: true, value: [] })
    fake.receive({ t: 'result', rpcId: second.rpcId, ok: false, error: { code: 'user', message: 'no' } })
    await expect(ok).resolves.toEqual([])
    await expect(failing).rejects.toBeInstanceOf(RpcError)
    fake.receive({ t: 'hello', deviceId: 'p', deviceName: 'phone', desktops: [] })
    fake.receive({ t: 'desktops', desktops: [] })
    fake.receive({ t: 'event', desktopId: 'd1', seq: 1, event: { type: 'workspaces', workspaces: [] } })
    expect(l.onHello).toHaveBeenCalled()
    expect(l.onDesktops).toHaveBeenCalledWith([])
    expect(l.onEvent).toHaveBeenCalledWith('d1', { type: 'workspaces', workspaces: [] })
  })

  it('fails calls while closed, on close and on the deadline', async () => {
    const socket = make(listeners())
    socket.start()
    await expect(socket.rpc('d1', 'workspaces', [])).rejects.toMatchObject({ error: { code: 'desktopOffline' } })
    FakeSocket.instances[0].open()
    const late = socket.rpc('d1', 'workspaces', [])
    vi.advanceTimersByTime(20_000)
    await expect(late).rejects.toMatchObject({ error: { code: 'timeout' } })
    const cut = socket.rpc('d1', 'workspaces', [])
    FakeSocket.instances[0].lose()
    await expect(cut).rejects.toMatchObject({ error: { code: 'desktopOffline' } })
  })

  it('counts subscriptions and renews them after reconnecting', () => {
    const l = listeners()
    const socket = make(l)
    socket.start()
    FakeSocket.instances[0].open()
    const target = { workspaceId: 'w', conversationId: 'c' }
    const off1 = socket.subscribe('d1', target)
    const off2 = socket.subscribe('d1', target)
    expect(FakeSocket.instances[0].sent.filter((f) => f.t === 'subscribe')).toHaveLength(1)
    off1()
    expect(FakeSocket.instances[0].sent.some((f) => f.t === 'unsubscribe')).toBe(false)
    FakeSocket.instances[0].lose()
    vi.advanceTimersByTime(1_500)
    FakeSocket.instances[1].open()
    expect(FakeSocket.instances[1].sent).toContainEqual({ t: 'subscribe', desktopId: 'd1', ...target })
    off2()
    expect(FakeSocket.instances[1].sent.at(-1)).toEqual({ t: 'unsubscribe', desktopId: 'd1', ...target })
    expect(l.states).toEqual(['connecting', 'open', 'closed', 'connecting', 'open'])
  })

  it('probes a socket that may have died while the tab slept', () => {
    const l = listeners()
    const socket = make(l)
    socket.start()
    const fake = FakeSocket.instances[0]
    fake.open()
    vi.advanceTimersByTime(100)
    socket.probe(1_000)
    expect(fake.sent.at(-1)).toEqual({ t: 'ping' })
    vi.advanceTimersByTime(100)
    fake.receive({ t: 'pong' })
    vi.advanceTimersByTime(1_500)
    expect(l.states.at(-1)).toBe('open')
    socket.probe(1_000)
    vi.advanceTimersByTime(1_500)
    expect(l.states.at(-1)).toBe('closed')
  })
})

describe('RelaySocket on a link that stopped answering', () => {
  it('gives up on a silent socket without waiting for its close event, failing the calls and reconnecting', async () => {
    const l = listeners()
    const socket = make(l)
    socket.start()
    const dead = FakeSocket.instances[0]
    dead.open()
    const call = socket.rpc('d1', 'workspaces', [])
    socket.probe(1_000)
    vi.advanceTimersByTime(1_000)
    expect(l.states.at(-1)).toBe('closed')
    expect(dead.closeCalls).toBe(1)
    await expect(call).rejects.toMatchObject({ error: { code: 'desktopOffline' } })
    await expect(socket.rpc('d1', 'workspaces', [])).rejects.toMatchObject({ error: { code: 'desktopOffline' } })
    vi.advanceTimersByTime(1_500)
    expect(FakeSocket.instances).toHaveLength(2)
    expect(l.states.at(-1)).toBe('connecting')
  })

  it('drops a socket the heartbeat finds silent', () => {
    const l = listeners()
    const socket = make(l)
    socket.start()
    FakeSocket.instances[0].open()
    vi.advanceTimersByTime(3 * REMOTE_HEARTBEAT_MS)
    expect(l.states.at(-1)).toBe('closed')
    vi.advanceTimersByTime(1_500)
    expect(FakeSocket.instances).toHaveLength(2)
  })

  it('ignores the late close of a dropped socket: it neither closes the new one nor reconnects twice', () => {
    const l = listeners()
    const socket = make(l)
    socket.start()
    const dead = FakeSocket.instances[0]
    dead.open()
    socket.probe(1_000)
    vi.advanceTimersByTime(1_500)
    vi.advanceTimersByTime(1_500)
    const fresh = FakeSocket.instances[1]
    fresh.open()
    const states = [...l.states]
    vi.advanceTimersByTime(SLOW_CLOSE_MS)
    expect(l.states).toEqual(states)
    expect(FakeSocket.instances).toHaveLength(2)
    expect(fresh.readyState).toBe(WebSocket.OPEN)
  })

  it('reconnectNow replaces a socket that never finished connecting, without waiting for its close', () => {
    const l = listeners()
    const socket = make(l)
    socket.start()
    const stuck = FakeSocket.instances[0]
    socket.reconnectNow()
    expect(stuck.closeCalls).toBe(1)
    expect(FakeSocket.instances).toHaveLength(2)
    expect(l.states.at(-1)).toBe('connecting')
    vi.advanceTimersByTime(SLOW_CLOSE_MS)
    expect(FakeSocket.instances).toHaveLength(2)
  })

  it('reconnectNow leaves an open socket alone', () => {
    const socket = make(listeners())
    socket.start()
    FakeSocket.instances[0].open()
    socket.reconnectNow()
    expect(FakeSocket.instances).toHaveLength(1)
  })
})
