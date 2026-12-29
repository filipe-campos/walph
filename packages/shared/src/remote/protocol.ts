// WebSocket frames between the relay and its two kinds of clients (desktop and web), as JSON text frames.
// Every side parses what it receives with the `parse*` functions: a frame that does not fit is dropped.
import { isFiniteNumber, isNonEmptyString, isRecord } from '../guards'
import type { RemoteDesktop, RemoteError, RemoteEvent, RemotePush, RemoteTarget } from './types'

export const REMOTE_PROTOCOL_VERSION = 1
export const REMOTE_MAX_FRAME_BYTES = 8 * 1024 * 1024
/** Each side pings at this pace and drops a peer silent for twice as long. */
export const REMOTE_HEARTBEAT_MS = 25_000
/** A desktop that does not authenticate in this time is disconnected. */
export const REMOTE_HELLO_TIMEOUT_MS = 10_000

export const REMOTE_SOCKET_PATHS = { desktop: '/ws/desktop', web: '/ws/web' } as const

export const REMOTE_CLOSE = {
  unauthorized: 4401,
  badProtocol: 4400,
  helloTimeout: 4408,
  /** The same desktop connected again: the older socket goes. */
  replaced: 4409,
  revoked: 4403
} as const

export type RpcResult = { ok: true; value: unknown } | { ok: false; error: RemoteError }

export type DesktopToRelay =
  | { t: 'hello'; v: number; token: string; name: string; appVersion: string; platform: string }
  | ({ t: 'result'; rpcId: string } & RpcResult)
  | { t: 'event'; seq: number; event: RemoteEvent }
  | { t: 'push'; push: RemotePush }
  | { t: 'ping' }
  | { t: 'pong' }

export type RelayToDesktop =
  | { t: 'welcome'; desktopId: string }
  | { t: 'rpc'; rpcId: string; deviceId: string; method: string; args: unknown[] }
  | { t: 'interest'; targets: RemoteTarget[] }
  | { t: 'ping' }
  | { t: 'pong' }

export type WebToRelay =
  | { t: 'rpc'; rpcId: string; desktopId: string; method: string; args: unknown[] }
  | ({ t: 'subscribe' } & RemoteTarget & { desktopId: string })
  | ({ t: 'unsubscribe' } & RemoteTarget & { desktopId: string })
  | { t: 'ping' }
  | { t: 'pong' }

export type RelayToWeb =
  | { t: 'hello'; deviceId: string; deviceName: string; desktops: RemoteDesktop[] }
  | { t: 'desktops'; desktops: RemoteDesktop[] }
  | { t: 'event'; desktopId: string; seq: number; event: RemoteEvent }
  | ({ t: 'result'; rpcId: string } & RpcResult)
  | { t: 'ping' }
  | { t: 'pong' }

/** The JSON of a text frame, or `null` if it is not an object. */
export function decodeFrame(raw: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(raw)
    return isRecord(value) ? value : null
  } catch {
    return null
  }
}

const isString = (v: unknown): v is string => typeof v === 'string'
const isId = (v: unknown): v is string => isNonEmptyString(v) && v.length <= 200

function parseTarget(f: Record<string, unknown>): RemoteTarget | null {
  return isId(f.workspaceId) && isId(f.conversationId)
    ? { workspaceId: f.workspaceId, conversationId: f.conversationId }
    : null
}

function parseError(v: unknown): RemoteError | null {
  return isRecord(v) && isNonEmptyString(v.code) && isString(v.message)
    ? { code: v.code as RemoteError['code'], message: v.message }
    : null
}

function parseResult(f: Record<string, unknown>): ({ t: 'result'; rpcId: string } & RpcResult) | null {
  if (!isId(f.rpcId)) return null
  if (f.ok === true) return { t: 'result', rpcId: f.rpcId, ok: true, value: f.value }
  const error = f.ok === false ? parseError(f.error) : null
  return error ? { t: 'result', rpcId: f.rpcId, ok: false, error } : null
}

function parsePush(v: unknown): RemotePush | null {
  if (!isRecord(v) || !isId(v.tag) || !isString(v.title) || !isString(v.body) || !isRecord(v.target)) return null
  const target = parseTarget(v.target)
  return target ? { tag: v.tag, title: v.title, body: v.body, target } : null
}

const isEvent = (v: unknown): v is RemoteEvent => isRecord(v) && isNonEmptyString(v.type)

export function parseDesktopFrame(f: Record<string, unknown>): DesktopToRelay | null {
  switch (f.t) {
    case 'hello':
      return isFiniteNumber(f.v) && isNonEmptyString(f.token) && isString(f.name) && isString(f.appVersion)
        ? {
            t: 'hello',
            v: f.v,
            token: f.token,
            name: f.name,
            appVersion: f.appVersion,
            platform: isString(f.platform) ? f.platform : ''
          }
        : null
    case 'result':
      return parseResult(f)
    case 'event':
      return isFiniteNumber(f.seq) && isEvent(f.event) ? { t: 'event', seq: f.seq, event: f.event } : null
    case 'push': {
      const push = parsePush(f.push)
      return push ? { t: 'push', push } : null
    }
    case 'ping':
    case 'pong':
      return { t: f.t }
    default:
      return null
  }
}

export function parseRelayToDesktop(f: Record<string, unknown>): RelayToDesktop | null {
  switch (f.t) {
    case 'welcome':
      return isId(f.desktopId) ? { t: 'welcome', desktopId: f.desktopId } : null
    case 'rpc':
      return isId(f.rpcId) && isId(f.deviceId) && isNonEmptyString(f.method) && Array.isArray(f.args)
        ? { t: 'rpc', rpcId: f.rpcId, deviceId: f.deviceId, method: f.method, args: f.args as unknown[] }
        : null
    case 'interest': {
      if (!Array.isArray(f.targets)) return null
      const targets = f.targets.map((t) => (isRecord(t) ? parseTarget(t) : null))
      return targets.every((t): t is RemoteTarget => t !== null) ? { t: 'interest', targets } : null
    }
    case 'ping':
    case 'pong':
      return { t: f.t }
    default:
      return null
  }
}

export function parseWebFrame(f: Record<string, unknown>): WebToRelay | null {
  switch (f.t) {
    case 'rpc':
      return isId(f.rpcId) && isId(f.desktopId) && isNonEmptyString(f.method) && Array.isArray(f.args)
        ? { t: 'rpc', rpcId: f.rpcId, desktopId: f.desktopId, method: f.method, args: f.args as unknown[] }
        : null
    case 'subscribe':
    case 'unsubscribe': {
      const target = parseTarget(f)
      return target && isId(f.desktopId) ? { t: f.t, desktopId: f.desktopId, ...target } : null
    }
    case 'ping':
    case 'pong':
      return { t: f.t }
    default:
      return null
  }
}

function isDesktop(v: unknown): v is RemoteDesktop {
  return isRecord(v) && isId(v.id) && isString(v.name) && typeof v.online === 'boolean'
}

export function parseRelayToWeb(f: Record<string, unknown>): RelayToWeb | null {
  switch (f.t) {
    case 'hello':
      return isId(f.deviceId) && isString(f.deviceName) && Array.isArray(f.desktops) && f.desktops.every(isDesktop)
        ? { t: 'hello', deviceId: f.deviceId, deviceName: f.deviceName, desktops: f.desktops }
        : null
    case 'desktops':
      return Array.isArray(f.desktops) && f.desktops.every(isDesktop) ? { t: 'desktops', desktops: f.desktops } : null
    case 'event':
      return isId(f.desktopId) && isFiniteNumber(f.seq) && isEvent(f.event)
        ? { t: 'event', desktopId: f.desktopId, seq: f.seq, event: f.event }
        : null
    case 'result':
      return parseResult(f)
    case 'ping':
    case 'pong':
      return { t: f.t }
    default:
      return null
  }
}
