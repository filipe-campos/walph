// The desktop's WebSocket to the relay: authenticates with its first frame, answers RPC calls, streams events and
// reconnects with backoff. Node's WebSocket has no ping/pong API, so the heartbeat is part of the protocol.

import {
  decodeFrame,
  parseRelayToDesktop,
  REMOTE_CLOSE,
  REMOTE_HEARTBEAT_MS,
  REMOTE_PROTOCOL_VERSION,
  type DesktopToRelay
} from '@shared/remote/protocol'
import type { RemoteTarget } from '@shared/remote/types'

export type ConnectionState = 'connecting' | 'connected' | 'closed'

/** Close codes after which retrying cannot help (credentials refused, another copy connected, other protocol). */
const FATAL_CODES: ReadonlySet<number> = new Set([
  REMOTE_CLOSE.unauthorized,
  REMOTE_CLOSE.revoked,
  REMOTE_CLOSE.replaced,
  REMOTE_CLOSE.badProtocol
])

export interface ConnectionHooks {
  /** `fatal` = the relay refused this desktop (code in `closeCode`); the connection stops retrying. */
  onState(state: ConnectionState, detail?: { fatal: boolean; closeCode: number }): void
  onWelcome(desktopId: string): void
  onRpc(rpcId: string, method: string, args: unknown[]): void
  onInterest(targets: RemoteTarget[]): void
}

export interface HelloInfo {
  token: string
  name: string
  appVersion: string
  platform: string
}

const MIN_DELAY_MS = 1_000
const MAX_DELAY_MS = 30_000

/** Delay before the attempt number `attempt` (0-based): doubles up to 30 s, with ±20% jitter so desktops spread out. */
export function backoffDelay(attempt: number, random = Math.random): number {
  const base = Math.min(MAX_DELAY_MS, MIN_DELAY_MS * 2 ** attempt)
  return Math.round(base * (0.8 + random() * 0.4))
}

export class RelayConnection {
  private socket: WebSocket | null = null
  private stopped = true
  private attempt = 0
  private retryTimer: NodeJS.Timeout | null = null
  private heartbeat: NodeJS.Timeout | null = null
  private lastHeard = 0

  constructor(
    private readonly url: string,
    private readonly hello: HelloInfo,
    private readonly hooks: ConnectionHooks,
    private readonly createSocket: (url: string) => WebSocket = (url) => new WebSocket(url)
  ) {}

  start(): void {
    if (!this.stopped) return
    this.stopped = false
    this.attempt = 0
    this.open()
  }

  stop(): void {
    this.stopped = true
    this.clearTimers()
    const socket = this.socket
    this.socket = null
    if (socket && socket.readyState <= WebSocket.OPEN) socket.close(1000)
  }

  /** Back from sleep or network change: the old socket may be dead without knowing it. */
  reconnectNow(): void {
    if (this.stopped) return
    this.attempt = 0
    this.dropSocket()
    this.open()
  }

  /** `false` when not connected: events are not queued (devices resync when the desktop comes back). */
  send(frame: DesktopToRelay): boolean {
    return this.sendText(JSON.stringify(frame))
  }

  sendText(text: string): boolean {
    if (this.socket?.readyState !== WebSocket.OPEN) return false
    this.socket.send(text)
    return true
  }

  private open(): void {
    if (this.stopped) return
    this.clearTimers()
    this.hooks.onState('connecting')
    let socket: WebSocket
    try {
      socket = this.createSocket(this.url)
    } catch {
      this.scheduleRetry()
      return
    }
    this.socket = socket
    socket.addEventListener('open', () => {
      if (this.socket !== socket) return
      this.lastHeard = Date.now()
      this.send({ t: 'hello', v: REMOTE_PROTOCOL_VERSION, ...this.hello })
      this.heartbeat = setInterval(() => this.beat(socket), REMOTE_HEARTBEAT_MS)
    })
    socket.addEventListener('message', (message) => {
      if (this.socket !== socket || typeof message.data !== 'string') return
      this.lastHeard = Date.now()
      this.receive(message.data)
    })
    socket.addEventListener('close', (event) => {
      if (this.socket !== socket) return
      this.socket = null
      this.clearTimers()
      if (FATAL_CODES.has(event.code)) {
        this.stopped = true
        this.hooks.onState('closed', { fatal: true, closeCode: event.code })
        return
      }
      this.hooks.onState('closed', { fatal: false, closeCode: event.code })
      this.scheduleRetry()
    })
    // `close` always follows `error`: the retry is decided there.
    socket.addEventListener('error', () => undefined)
  }

  private receive(raw: string): void {
    const decoded = decodeFrame(raw)
    const frame = decoded ? parseRelayToDesktop(decoded) : null
    if (!frame) return
    switch (frame.t) {
      case 'welcome':
        this.attempt = 0
        this.hooks.onState('connected')
        this.hooks.onWelcome(frame.desktopId)
        break
      case 'rpc':
        this.hooks.onRpc(frame.rpcId, frame.method, frame.args)
        break
      case 'interest':
        this.hooks.onInterest(frame.targets)
        break
      case 'ping':
        this.send({ t: 'pong' })
        break
      case 'pong':
        break
    }
  }

  private beat(socket: WebSocket): void {
    if (Date.now() - this.lastHeard > 2.5 * REMOTE_HEARTBEAT_MS) {
      // Silent relay (dead link): `close` would wait for the TCP timeout, start over now.
      this.dropSocket()
      this.hooks.onState('closed', { fatal: false, closeCode: 4000 })
      this.scheduleRetry()
      return
    }
    if (this.socket === socket) this.send({ t: 'ping' })
  }

  private dropSocket(): void {
    const socket = this.socket
    this.socket = null
    this.clearTimers()
    if (socket && socket.readyState <= WebSocket.OPEN) socket.close(4000)
  }

  private scheduleRetry(): void {
    if (this.stopped) return
    this.retryTimer = setTimeout(() => this.open(), backoffDelay(this.attempt++))
  }

  private clearTimers(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer)
    if (this.heartbeat) clearInterval(this.heartbeat)
    this.retryTimer = null
    this.heartbeat = null
  }
}
