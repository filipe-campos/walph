// HTTP endpoints of the relay: desktop registration, device pairing, device management and Web Push.
import { isNonEmptyString, isRecord } from '../guards'

export const REMOTE_HTTP = {
  /** POST, `Authorization: Bearer <registration token>` → `RegisterDesktopResponse`. */
  desktops: '/api/desktops',
  /** DELETE, desktop token: the desktop forgets the relay (its registration and pending pairings go). */
  desktopSelf: '/api/desktops/self',
  /** POST, desktop token → `PairingResponse`. */
  pairings: '/api/pairings',
  /** POST `RedeemRequest` → sets the device cookie, `RedeemResponse`. */
  redeem: '/api/pairings/redeem',
  /** GET → `RemoteDevice[]`; `DELETE /api/devices/:id` revokes (desktop token or device cookie). */
  devices: '/api/devices',
  /** GET → `RemoteDevice` of the calling device. */
  me: '/api/me',
  /** POST: revokes the calling device and clears its cookie. */
  logout: '/api/logout',
  /** GET → `PushKeyResponse`. */
  pushKey: '/api/push/key',
  /** POST `PushSubscriptionRequest` (device cookie); DELETE removes this device's subscription. */
  pushSubscription: '/api/push/subscription',
  health: '/healthz'
} as const

export interface RegisterDesktopRequest {
  name: string
}

export interface RegisterDesktopResponse {
  desktopId: string
  token: string
}

export interface PairingResponse {
  /** Formatted for display (`XXXX-XXXX`); `normalizePairingCode` reads any spelling of it. */
  code: string
  /** ms since the epoch. */
  expiresAt: number
  /** Web app URL that redeems the code when opened (the QR code). */
  url: string
}

export interface RedeemRequest {
  code: string
  deviceName: string
}

export interface RedeemResponse {
  deviceId: string
}

export interface RemoteDevice {
  id: string
  name: string
  createdAt: number
  lastSeenAt: number | null
  online: boolean
  push: boolean
}

export interface PushKeyResponse {
  publicKey: string
}

export interface PushSubscriptionRequest {
  endpoint: string
  keys: { p256dh: string; auth: string }
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])

/** The relay base URL as typed in the settings: https, or http only for a server on this machine. */
export function parseServerUrl(value: string): URL | null {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return null
  }
  if (url.username || url.password || url.search || url.hash) return null
  if (url.protocol === 'https:') return url
  return url.protocol === 'http:' && LOOPBACK.has(url.hostname) ? url : null
}

/** Setting validator: empty (not configured) or a URL `parseServerUrl` accepts. */
export const isRemoteServerUrl = (v: unknown): v is string =>
  typeof v === 'string' && (v === '' || parseServerUrl(v) !== null)

/** `https://host/base` + `/ws/desktop` → `wss://host/base/ws/desktop` (and `http` → `ws` on loopback). */
export function relayUrl(serverUrl: string, path: string, socket = false): string {
  const url = parseServerUrl(serverUrl)
  if (!url) throw new Error(`invalid relay URL: ${serverUrl}`)
  const base = url.pathname.replace(/\/+$/, '')
  const protocol = socket ? (url.protocol === 'https:' ? 'wss:' : 'ws:') : url.protocol
  return `${protocol}//${url.host}${base}${path}`
}

export const PAIRING_CODE_LENGTH = 8
/** Crockford base32: no I, L, O or U, so a code read aloud or typed from a phone has no look-alikes. */
export const PAIRING_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

/** `abcd efgh`, `ABCD-EFGH`, `abcdefgh` → `ABCDEFGH`; `null` if it cannot be a code. Look-alikes map to digits. */
export function normalizePairingCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1')
  if (code.length !== PAIRING_CODE_LENGTH) return null
  return [...code].every((c) => PAIRING_ALPHABET.includes(c)) ? code : null
}

export const formatPairingCode = (code: string): string => `${code.slice(0, 4)}-${code.slice(4)}`

export function parsePushSubscription(v: unknown): PushSubscriptionRequest | null {
  if (!isRecord(v) || !isNonEmptyString(v.endpoint) || !isRecord(v.keys)) return null
  const { p256dh, auth } = v.keys
  if (!isNonEmptyString(p256dh) || !isNonEmptyString(auth)) return null
  try {
    if (new URL(v.endpoint).protocol !== 'https:') return null
  } catch {
    return null
  }
  return { endpoint: v.endpoint, keys: { p256dh, auth } }
}
