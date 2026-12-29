import type { FastifyBaseLogger } from 'fastify'
import type { WebSocket } from 'ws'
import { isRecord } from '@shared/guards'
import {
  parseDesktopFrame,
  parseWebFrame,
  REMOTE_CLOSE,
  REMOTE_HEARTBEAT_MS,
  REMOTE_HELLO_TIMEOUT_MS,
  REMOTE_PROTOCOL_VERSION,
  type DesktopToRelay,
  type RelayToWeb,
  type RpcResult,
  type WebToRelay
} from '@shared/remote/protocol'
import { desktopRpcSpec, isDesktopRpcMethod, type DesktopRpcMethod } from '@shared/remote/rpc'
import type { RemoteDesktop, RemoteError, RemoteTarget } from '@shared/remote/types'
import { targetKey, unionTargets } from './interest'
import { cleanName, cleanText } from './names'
import type { PushNotifier } from './push'
import { closeSocket, frameBytes, isOpen, readFrame, sendFrame, sendText } from './sockets'
import type { DeviceRecord, RelayStore } from './store'
import { newId } from './tokens'

export interface HubTimings {
  heartbeatMs: number
  helloTimeoutMs: number
  rpcTimeoutMs: (method: DesktopRpcMethod) => number
}

/** The caller gives up at the spec deadline; the relay waits a little longer so the desktop's own error wins. */
const RPC_GRACE_MS = 5_000

export const DEFAULT_TIMINGS: HubTimings = {
  heartbeatMs: REMOTE_HEARTBEAT_MS,
  helloTimeoutMs: REMOTE_HELLO_TIMEOUT_MS,
  rpcTimeoutMs: (method) => desktopRpcSpec[method].timeoutMs + RPC_GRACE_MS
}

const MAX_LABEL_LENGTH = 40
const MAX_HELLO_BYTES = 16 * 1024

const OFFLINE: RemoteError = { code: 'desktopOffline', message: 'The desktop is offline' }
const TIMED_OUT: RemoteError = { code: 'timeout', message: 'The desktop did not answer in time' }
const UNKNOWN_METHOD: RemoteError = { code: 'badRequest', message: 'Unknown method' }

interface Peer {
  readonly socket: WebSocket
  /** `performance.now()` of the last frame received, whatever it was. */
  lastFrameAt: number
}

interface DesktopPeer extends Peer {
  /** `null` until the hello authenticates it. */
  desktopId: string | null
  helloTimer: NodeJS.Timeout
  /** When this connection authenticated: devices resync when it changes (events of the gap are lost). */
  connectedAt: number | null
}

interface WebPeer extends Peer {
  readonly deviceId: string
  /** desktopId → targetKey → target. */
  readonly subscriptions: Map<string, Map<string, RemoteTarget>>
}

interface PendingCall {
  web: WebPeer
  webRpcId: string
  /** The socket the call went through: a reconnected desktop does not know the calls of its previous socket. */
  desktop: DesktopPeer
  timer: NodeJS.Timeout
}

export interface HubDeps {
  store: RelayStore
  notifier: PushNotifier
  now: () => number
  log: FastifyBaseLogger
  timings: HubTimings
}

/** Routes the WebSocket traffic: RPC calls web → desktop, events desktop → web, interest and push. */
export class Hub {
  /** Authenticated peers, which the heartbeat watches (a desktop before its hello has the hello timer instead). */
  private readonly peers = new Set<Peer>()
  private readonly desktopPeers = new Map<string, DesktopPeer>()
  private readonly webPeers = new Set<WebPeer>()
  private readonly pending = new Map<string, PendingCall>()
  /** desktopId → JSON of the last `interest` sent to it. */
  private readonly sentInterest = new Map<string, string>()
  private readonly heartbeat: NodeJS.Timeout
  private closed = false

  constructor(private readonly deps: HubDeps) {
    this.heartbeat = setInterval(() => this.sweep(), deps.timings.heartbeatMs)
    this.heartbeat.unref()
  }

  desktops(): RemoteDesktop[] {
    return this.deps.store.desktops.list().map((desktop) => ({
      id: desktop.id,
      name: desktop.name,
      online: this.desktopPeers.has(desktop.id),
      platform: desktop.platform,
      appVersion: desktop.appVersion,
      lastSeenAt: desktop.lastSeenAt,
      connectedAt: this.desktopPeers.get(desktop.id)?.connectedAt ?? null
    }))
  }

  /** Devices with an open socket that follow the conversation: they see it live, a push would only repeat it. */
  watchingDevices(desktopId: string, target: RemoteTarget): Set<string> {
    const key = targetKey(target)
    const watching = new Set<string>()
    for (const web of this.webPeers) if (web.subscriptions.get(desktopId)?.has(key)) watching.add(web.deviceId)
    return watching
  }

  isDeviceOnline(deviceId: string): boolean {
    for (const web of this.webPeers) if (web.deviceId === deviceId) return true
    return false
  }

  broadcastDesktops(): void {
    this.broadcast({ t: 'desktops', desktops: this.desktops() })
  }

  disconnectDesktop(desktopId: string, code: number, reason: string): void {
    const peer = this.desktopPeers.get(desktopId)
    if (peer) closeSocket(peer.socket, code, reason)
  }

  disconnectDevice(deviceId: string, code: number, reason: string): void {
    for (const web of this.webPeers) if (web.deviceId === deviceId) closeSocket(web.socket, code, reason)
  }

  acceptDesktop(socket: WebSocket): void {
    const peer: DesktopPeer = {
      socket,
      lastFrameAt: performance.now(),
      desktopId: null,
      connectedAt: null,
      helloTimer: setTimeout(
        () => closeSocket(socket, REMOTE_CLOSE.helloTimeout, 'hello timeout'),
        this.deps.timings.helloTimeoutMs
      )
    }
    socket.on('message', (data, isBinary) => {
      peer.lastFrameAt = performance.now()
      // Before the hello nothing big is expected: an anonymous socket does not get 8 MiB frames parsed.
      if (peer.desktopId === null && frameBytes(data) > MAX_HELLO_BYTES) {
        closeSocket(socket, REMOTE_CLOSE.badProtocol, 'hello too large')
        return
      }
      // A socket being closed (rejected hello, revoked, replaced) is not listened to anymore.
      const raw = isOpen(socket) ? readFrame(data, isBinary) : null
      if (raw) this.onDesktopFrame(peer, raw)
    })
    socket.on('close', () => this.onDesktopClose(peer))
  }

  acceptWeb(socket: WebSocket, device: Readonly<DeviceRecord>): void {
    const peer: WebPeer = { socket, lastFrameAt: performance.now(), deviceId: device.id, subscriptions: new Map() }
    this.peers.add(peer)
    this.webPeers.add(peer)
    this.deps.store.devices.update(device.id, { lastSeenAt: this.deps.now() })
    socket.on('message', (data, isBinary) => {
      peer.lastFrameAt = performance.now()
      const raw = isOpen(socket) ? readFrame(data, isBinary) : null
      const frame = raw && parseWebFrame(raw)
      if (frame) this.onWebFrame(peer, frame)
    })
    socket.on('close', () => this.onWebClose(peer))
    sendFrame(socket, { t: 'hello', deviceId: device.id, deviceName: device.name, desktops: this.desktops() })
  }

  /** Stops the timers; the sockets are closed by the server. */
  close(): void {
    this.closed = true
    clearInterval(this.heartbeat)
    for (const call of this.pending.values()) clearTimeout(call.timer)
    this.pending.clear()
  }

  private onDesktopFrame(peer: DesktopPeer, raw: Record<string, unknown>): void {
    const frame = parseDesktopFrame(raw)
    if (peer.desktopId === null) {
      if (frame?.t === 'hello') this.onHello(peer, frame)
      else closeSocket(peer.socket, REMOTE_CLOSE.badProtocol, 'hello expected')
      return
    }
    if (!frame) return
    const desktopId = peer.desktopId
    switch (frame.t) {
      case 'result':
        this.onResult(peer, frame)
        return
      case 'event':
        this.onEvent(desktopId, frame)
        return
      case 'push':
        void this.deps.notifier.show(desktopId, frame.push, this.watchingDevices(desktopId, frame.push.target))
        return
      case 'ping':
        sendFrame(peer.socket, { t: 'pong' })
        return
      case 'hello':
      case 'pong':
        return
    }
  }

  private onHello(peer: DesktopPeer, hello: Extract<DesktopToRelay, { t: 'hello' }>): void {
    clearTimeout(peer.helloTimer)
    if (hello.v !== REMOTE_PROTOCOL_VERSION) {
      closeSocket(peer.socket, REMOTE_CLOSE.badProtocol, 'unsupported protocol version')
      return
    }
    const { store, now } = this.deps
    const desktop = store.desktops.byToken(hello.token)
    if (!desktop) {
      closeSocket(peer.socket, REMOTE_CLOSE.unauthorized, 'unauthorized')
      return
    }
    peer.desktopId = desktop.id
    peer.connectedAt = now()
    const previous = this.desktopPeers.get(desktop.id)
    this.desktopPeers.set(desktop.id, peer)
    this.peers.add(peer)
    if (previous) closeSocket(previous.socket, REMOTE_CLOSE.replaced, 'replaced by a new connection')
    store.desktops.update(desktop.id, {
      name: cleanName(hello.name, desktop.name),
      platform: cleanText(hello.platform, MAX_LABEL_LENGTH) || null,
      appVersion: cleanText(hello.appVersion, MAX_LABEL_LENGTH) || null,
      lastSeenAt: now()
    })
    sendFrame(peer.socket, { t: 'welcome', desktopId: desktop.id })
    this.sendInterest(desktop.id, false)
    this.broadcastDesktops()
  }

  private onDesktopClose(peer: DesktopPeer): void {
    clearTimeout(peer.helloTimer)
    this.peers.delete(peer)
    for (const [rpcId, call] of this.pending)
      if (call.desktop === peer) this.settle(rpcId, { ok: false, error: OFFLINE })
    const desktopId = peer.desktopId
    if (desktopId === null || this.desktopPeers.get(desktopId) !== peer) return
    this.desktopPeers.delete(desktopId)
    this.sentInterest.delete(desktopId)
    this.deps.store.desktops.update(desktopId, { lastSeenAt: this.deps.now() })
    this.broadcastDesktops()
  }

  private onWebFrame(peer: WebPeer, frame: WebToRelay): void {
    switch (frame.t) {
      case 'rpc':
        this.onRpc(peer, frame)
        return
      case 'subscribe':
      case 'unsubscribe':
        this.onSubscription(peer, frame)
        return
      case 'ping':
        sendFrame(peer.socket, { t: 'pong' })
        return
      case 'pong':
        return
    }
  }

  private onWebClose(peer: WebPeer): void {
    this.peers.delete(peer)
    this.webPeers.delete(peer)
    for (const [rpcId, call] of this.pending) {
      if (call.web !== peer) continue
      clearTimeout(call.timer)
      this.pending.delete(rpcId)
    }
    for (const desktopId of peer.subscriptions.keys()) this.updateInterest(desktopId)
    this.deps.store.devices.update(peer.deviceId, { lastSeenAt: this.deps.now() })
  }

  private onRpc(web: WebPeer, frame: Extract<WebToRelay, { t: 'rpc' }>): void {
    const fail = (error: RemoteError): void =>
      sendFrame(web.socket, { t: 'result', rpcId: frame.rpcId, ok: false, error })
    if (!isDesktopRpcMethod(frame.method)) return fail(UNKNOWN_METHOD)
    const desktop = this.desktopPeers.get(frame.desktopId)
    if (!desktop) return fail(OFFLINE)
    const rpcId = newId()
    const timer = setTimeout(
      () => this.settle(rpcId, { ok: false, error: TIMED_OUT }),
      this.deps.timings.rpcTimeoutMs(frame.method)
    )
    this.pending.set(rpcId, { web, webRpcId: frame.rpcId, desktop, timer })
    sendFrame(desktop.socket, { t: 'rpc', rpcId, deviceId: web.deviceId, method: frame.method, args: frame.args })
  }

  private onResult(desktop: DesktopPeer, frame: Extract<DesktopToRelay, { t: 'result' }>): void {
    if (this.pending.get(frame.rpcId)?.desktop !== desktop) return
    this.settle(frame.rpcId, frame.ok ? { ok: true, value: frame.value } : { ok: false, error: frame.error })
  }

  private settle(rpcId: string, result: RpcResult): void {
    const call = this.pending.get(rpcId)
    if (!call) return
    this.pending.delete(rpcId)
    clearTimeout(call.timer)
    sendFrame(call.web.socket, { t: 'result', rpcId: call.webRpcId, ...result })
  }

  private onEvent(desktopId: string, frame: Extract<DesktopToRelay, { t: 'event' }>): void {
    // Only `type` is checked by the parser: the rest is still unverified desktop data.
    const event: unknown = frame.event
    if (!isRecord(event)) return
    const text = JSON.stringify({ t: 'event', desktopId, seq: frame.seq, event: frame.event } satisfies RelayToWeb)
    switch (event.type) {
      case 'workspaces':
      case 'conversationRemoved':
        for (const web of this.webPeers) sendText(web.socket, text)
        return
      case 'claude': {
        const inner = event.event
        if (typeof event.workspaceId !== 'string' || !isRecord(inner) || typeof inner.id !== 'string') return
        const key = targetKey({ workspaceId: event.workspaceId, conversationId: inner.id })
        for (const web of this.webPeers) if (web.subscriptions.get(desktopId)?.has(key)) sendText(web.socket, text)
        return
      }
      default:
        this.deps.log.debug({ type: event.type }, 'dropped an event of unknown type')
    }
  }

  private onSubscription(peer: WebPeer, frame: Extract<WebToRelay, { t: 'subscribe' | 'unsubscribe' }>): void {
    const target = { workspaceId: frame.workspaceId, conversationId: frame.conversationId }
    const key = targetKey(target)
    const targets = peer.subscriptions.get(frame.desktopId) ?? new Map<string, RemoteTarget>()
    if (frame.t === 'subscribe') {
      if (targets.has(key)) return
      targets.set(key, target)
      peer.subscriptions.set(frame.desktopId, targets)
    } else {
      if (!targets.delete(key)) return
      if (targets.size === 0) peer.subscriptions.delete(frame.desktopId)
    }
    this.updateInterest(frame.desktopId)
  }

  // Right away, never debounced: the device asks for the snapshot right after subscribing, and the socket order makes
  // the desktop see the interest before that call, so no event falls between the snapshot and the stream.
  private updateInterest(desktopId: string): void {
    if (!this.closed && this.desktopPeers.has(desktopId)) this.sendInterest(desktopId, true)
  }

  private sendInterest(desktopId: string, onlyIfChanged: boolean): void {
    const peer = this.desktopPeers.get(desktopId)
    if (!peer) return
    const targets = unionTargets(
      [...this.webPeers].flatMap((web) => {
        const subscribed = web.subscriptions.get(desktopId)
        return subscribed ? [subscribed.values()] : []
      })
    )
    const json = JSON.stringify(targets)
    if (onlyIfChanged && this.sentInterest.get(desktopId) === json) return
    this.sentInterest.set(desktopId, json)
    sendFrame(peer.socket, { t: 'interest', targets })
  }

  private broadcast(frame: RelayToWeb): void {
    const text = JSON.stringify(frame)
    for (const web of this.webPeers) sendText(web.socket, text)
  }

  /** Pings every peer and drops the ones silent for two beats (no frame at all, not even a pong). */
  private sweep(): void {
    const now = performance.now()
    for (const peer of this.peers) {
      if (now - peer.lastFrameAt > 2 * this.deps.timings.heartbeatMs) peer.socket.terminate()
      else sendFrame(peer.socket, { t: 'ping' })
    }
  }
}
