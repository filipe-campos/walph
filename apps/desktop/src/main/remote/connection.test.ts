import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { REMOTE_CLOSE, REMOTE_HEARTBEAT_MS } from '@shared/remote/protocol'
import { backoffDelay, RelayConnection, type ConnectionHooks } from './connection'

type Listener = (event: { data?: unknown; code?: number }) => void

class FakeSocket {
  static instances: FakeSocket[] = []
  readyState: number = WebSocket.CONNECTING
  sent: unknown[] = []
  closedWith: number | null = null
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
  close(code: number): void {
    this.closedWith = code
    this.readyState = WebSocket.CLOSED
  }
  fire(type: string, event: { data?: unknown; code?: number } = {}): void {
    for (const l of this.listeners.get(type) ?? []) l(event)
  }
  open(): void {
    this.readyState = WebSocket.OPEN
    this.fire('open')
  }
  receive(frame: unknown): void {
    this.fire('message', { data: JSON.stringify(frame) })
  }
  drop(code: number): void {
    this.readyState = WebSocket.CLOSED
    this.fire('close', { code })
  }
}

const hooks = (): ConnectionHooks & { states: string[] } => {
  const states: string[] = []
  return {
    states,
    onState: vi.fn((state, detail) => states.push(detail?.fatal ? `${state}:fatal` : state)),
    onWelcome: vi.fn(),
    onRpc: vi.fn(),
    onInterest: vi.fn()
  }
}

const connect = (h: ConnectionHooks): RelayConnection =>
  new RelayConnection(
    'wss://relay/ws/desktop',
    { token: 'tk', name: 'mac', appVersion: '1.0.0', platform: 'darwin' },
    h,
    (url) => new FakeSocket(url) as unknown as WebSocket
  )

beforeEach(() => {
  FakeSocket.instances = []
  vi.useFakeTimers()
})
afterEach(() => vi.useRealTimers())

describe('backoffDelay', () => {
  it('doubles from 1 s up to 30 s with ±20% jitter', () => {
    expect(backoffDelay(0, () => 0.5)).toBe(1000)
    expect(backoffDelay(3, () => 0.5)).toBe(8000)
    expect(backoffDelay(10, () => 0.5)).toBe(30_000)
    expect(backoffDelay(0, () => 0)).toBe(800)
    expect(backoffDelay(0, () => 1)).toBe(1200)
  })
})

describe('RelayConnection', () => {
  it('says hello on open, becomes connected on welcome and routes rpc, interest and ping', () => {
    const h = hooks()
    connect(h).start()
    const socket = FakeSocket.instances[0]
    socket.open()
    expect(socket.sent[0]).toEqual({
      t: 'hello',
      v: 1,
      token: 'tk',
      name: 'mac',
      appVersion: '1.0.0',
      platform: 'darwin'
    })
    socket.receive({ t: 'welcome', desktopId: 'd1' })
    expect(h.states).toEqual(['connecting', 'connected'])
    expect(h.onWelcome).toHaveBeenCalledWith('d1')
    socket.receive({ t: 'rpc', rpcId: 'r1', deviceId: 'p', method: 'workspaces', args: [] })
    expect(h.onRpc).toHaveBeenCalledWith('r1', 'workspaces', [])
    socket.receive({ t: 'interest', targets: [{ workspaceId: 'w', conversationId: 'c' }] })
    expect(h.onInterest).toHaveBeenCalledWith([{ workspaceId: 'w', conversationId: 'c' }])
    socket.receive({ t: 'ping' })
    expect(socket.sent.at(-1)).toEqual({ t: 'pong' })
    socket.receive({ t: 'nonsense' })
    socket.fire('message', { data: 'not json' })
  })

  it('retries after a normal close and stops for good after a refusal', () => {
    const h = hooks()
    connect(h).start()
    FakeSocket.instances[0].open()
    FakeSocket.instances[0].drop(1006)
    expect(h.states).toEqual(['connecting', 'closed'])
    vi.advanceTimersByTime(1300)
    expect(FakeSocket.instances).toHaveLength(2)
    FakeSocket.instances[1].open()
    FakeSocket.instances[1].drop(REMOTE_CLOSE.revoked)
    expect(h.states.at(-1)).toBe('closed:fatal')
    vi.advanceTimersByTime(60_000)
    expect(FakeSocket.instances).toHaveLength(2)
  })

  it('drops a silent relay and starts over', () => {
    connect(hooks()).start()
    const socket = FakeSocket.instances[0]
    socket.open()
    vi.advanceTimersByTime(REMOTE_HEARTBEAT_MS)
    expect(socket.sent.at(-1)).toEqual({ t: 'ping' })
    vi.advanceTimersByTime(3 * REMOTE_HEARTBEAT_MS)
    expect(socket.closedWith).toBe(4000)
    vi.advanceTimersByTime(30_000)
    expect(FakeSocket.instances.length).toBeGreaterThan(1)
  })

  it('send reports false while not open and stop closes without retrying', () => {
    const connection = connect(hooks())
    connection.start()
    expect(connection.send({ t: 'ping' })).toBe(false)
    FakeSocket.instances[0].open()
    expect(connection.send({ t: 'ping' })).toBe(true)
    connection.stop()
    expect(FakeSocket.instances[0].closedWith).toBe(1000)
    vi.advanceTimersByTime(60_000)
    expect(FakeSocket.instances).toHaveLength(1)
  })
})
