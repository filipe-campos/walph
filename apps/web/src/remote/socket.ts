// The web app's WebSocket to the relay (same origin, authenticated by the device cookie): RPC calls to a desktop with
// the per-method deadline of `desktopRpcSpec`, the subscriptions of the conversations on screen (renewed after every
// reconnect) and the events and desktop list the relay pushes.

import {
  decodeFrame,
  parseRelayToWeb,
  REMOTE_HEARTBEAT_MS,
  REMOTE_SOCKET_PATHS,
  type WebToRelay
} from '@shared/remote/protocol'
import { desktopRpcSpec, type DesktopRpcMethod } from '@shared/remote/rpc'
import type { RemoteDesktop, RemoteError, RemoteEvent, RemoteTarget } from '@shared/remote/types'

export type SocketState = 'connecting' | 'open' | 'closed'

export class RpcError extends Error {
  constructor(readonly error: RemoteError) {
    super(error.message)
  }
}

export interface SocketListeners {
  onState(state: SocketState): void
  onHello(info: { deviceId: string; deviceName: string; desktops: RemoteDesktop[] }): void
  onDesktops(desktops: RemoteDesktop[]): void
  onEvent(desktopId: string, event: RemoteEvent): void
}

interface Pending {
  resolve(value: unknown): void
  reject(err: RpcError): void
  timer: ReturnType<typeof setTimeout>
}

const MAX_DELAY_MS = 30_000

export function socketUrl(location: Pick<Location, 'protocol' | 'host'>): string {
  return `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}${REMOTE_SOCKET_PATHS.web}`
}

const targetKey = (desktopId: string, t: RemoteTarget): string => `${desktopId}\n${t.workspaceId}\n${t.conversationId}`

export class RelaySocket {
  private socket: WebSocket | null = null
  private stopped = true
  private attempt = 0
  private retry: ReturnType<typeof setTimeout> | null = null
  private heartbeat: ReturnType<typeof setInterval> | null = null
  private lastHeard = 0
  private nextId = 0
  private readonly pending = new Map<string, Pending>()
  private readonly subscriptions = new Map<string, { desktopId: string; target: RemoteTarget; count: number }>()

  constructor(
    private readonly url: string,
    private readonly listeners: SocketListeners,
    private readonly createSocket: (url: string) => WebSocket = (url) => new WebSocket(url)
  ) {}

  start(): void {
    if (!this.stopped) return
    this.stopped = false
    this.open()
  }

  stop(): void {
    this.stopped = true
    this.clearTimers()
    this.socket?.close(1000)
    this.socket = null
    this.failPending({ code: 'desktopOffline', message: '' })
  }

  /** The tab became visible again or the network came back: do not wait for the backoff. */
  reconnectNow(): void {
    if (this.stopped || this.socket?.readyState === WebSocket.OPEN) return
    this.attempt = 0
    if (this.socket) this.drop(this.socket)
    this.open()
  }

  /**
   * The tab came back from the background: a socket the phone suspended still reads as open. Anything the relay
   * answers within the deadline proves it alive; otherwise it is dropped and reconnects.
   */
  probe(deadlineMs = 3_000): void {
    const socket = this.socket
    if (this.stopped || socket?.readyState !== WebSocket.OPEN) return
    const heardBefore = this.lastHeard
    this.send({ t: 'ping' })
    setTimeout(() => {
      if (this.socket === socket && this.lastHeard === heardBefore) this.drop(socket)
    }, deadlineMs)
  }

  rpc(desktopId: string, method: DesktopRpcMethod, args: unknown[]): Promise<unknown> {
    const rpcId = `r${++this.nextId}`
    return new Promise((resolve, reject) => {
      if (!this.send({ t: 'rpc', rpcId, desktopId, method, args })) {
        reject(new RpcError({ code: 'desktopOffline', message: '' }))
        return
      }
      const timer = setTimeout(() => {
        this.pending.delete(rpcId)
        reject(new RpcError({ code: 'timeout', message: '' }))
      }, desktopRpcSpec[method].timeoutMs + 2_000)
      this.pending.set(rpcId, { resolve, reject, timer })
    })
  }

  /** Follows a conversation (counted: two views of the same one unsubscribe once). Returns the unsubscribe. */
  subscribe(desktopId: string, target: RemoteTarget): () => void {
    const key = targetKey(desktopId, target)
    const entry = this.subscriptions.get(key)
    if (entry) entry.count++
    else {
      this.subscriptions.set(key, { desktopId, target, count: 1 })
      this.send({ t: 'subscribe', desktopId, ...target })
    }
    let done = false
    return () => {
      if (done) return
      done = true
      const current = this.subscriptions.get(key)
      if (!current) return
      if (--current.count > 0) return
      this.subscriptions.delete(key)
      this.send({ t: 'unsubscribe', desktopId, ...target })
    }
  }

  private send(frame: WebToRelay): boolean {
    if (this.socket?.readyState !== WebSocket.OPEN) return false
    this.socket.send(JSON.stringify(frame))
    return true
  }

  private open(): void {
    if (this.stopped) return
    this.clearTimers()
    this.listeners.onState('connecting')
    const socket = this.createSocket(this.url)
    this.socket = socket
    socket.addEventListener('open', () => {
      if (this.socket !== socket) return
      this.attempt = 0
      this.lastHeard = Date.now()
      for (const { desktopId, target } of this.subscriptions.values())
        this.send({ t: 'subscribe', desktopId, ...target })
      this.heartbeat = setInterval(() => this.beat(), REMOTE_HEARTBEAT_MS)
      this.listeners.onState('open')
    })
    socket.addEventListener('message', (message: MessageEvent<unknown>) => {
      if (this.socket !== socket || typeof message.data !== 'string') return
      this.lastHeard = Date.now()
      this.receive(message.data)
    })
    socket.addEventListener('close', () => this.drop(socket))
  }

  /**
   * What the `close` event does, without waiting for it: a dead link can take a minute to report it, and until then
   * the state would stay `open` with calls failing and nothing reconnecting. The late event is ignored (not current).
   */
  private drop(socket: WebSocket): void {
    if (this.socket !== socket) return
    this.socket = null
    this.clearTimers()
    this.failPending({ code: 'desktopOffline', message: '' })
    this.listeners.onState('closed')
    if (!this.stopped) {
      const delay = Math.min(MAX_DELAY_MS, 1_000 * 2 ** this.attempt++)
      this.retry = setTimeout(() => this.open(), delay * (0.8 + Math.random() * 0.4))
    }
    socket.close(4000)
  }

  private receive(raw: string): void {
    const decoded = decodeFrame(raw)
    const frame = decoded ? parseRelayToWeb(decoded) : null
    if (!frame) return
    switch (frame.t) {
      case 'hello':
        this.listeners.onHello(frame)
        break
      case 'desktops':
        this.listeners.onDesktops(frame.desktops)
        break
      case 'event':
        this.listeners.onEvent(frame.desktopId, frame.event)
        break
      case 'result': {
        const entry = this.pending.get(frame.rpcId)
        if (!entry) return
        this.pending.delete(frame.rpcId)
        clearTimeout(entry.timer)
        if (frame.ok) entry.resolve(frame.value)
        else entry.reject(new RpcError(frame.error))
        break
      }
      case 'ping':
        this.send({ t: 'pong' })
        break
      case 'pong':
        break
    }
  }

  private beat(): void {
    if (Date.now() - this.lastHeard > 2.5 * REMOTE_HEARTBEAT_MS) {
      if (this.socket) this.drop(this.socket)
      return
    }
    this.send({ t: 'ping' })
  }

  private failPending(error: RemoteError): void {
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer)
      entry.reject(new RpcError(error))
    }
    this.pending.clear()
  }

  private clearTimers(): void {
    if (this.retry) clearTimeout(this.retry)
    if (this.heartbeat) clearInterval(this.heartbeat)
    this.retry = null
    this.heartbeat = null
  }
}
