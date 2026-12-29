// The relay HTTP calls of the desktop: registration (with the token the owner set on the server), pairing codes and
// the paired devices. Answers are untrusted and checked before use.

import { t } from '@shared/i18n'
import { isFiniteNumber, isNonEmptyString, isRecord } from '@shared/guards'
import {
  REMOTE_HTTP,
  relayUrl,
  type PairingResponse,
  type RegisterDesktopRequest,
  type RegisterDesktopResponse,
  type RemoteDevice
} from '@shared/remote/http'
import { UserError } from '../errors'

const TIMEOUT_MS = 15_000

async function call(serverUrl: string, path: string, init: RequestInit, bearer: string): Promise<unknown> {
  let response: Response
  try {
    response = await fetch(relayUrl(serverUrl, path), {
      ...init,
      headers: { ...init.headers, Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' },
      // The token must never follow a redirect to another origin.
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS)
    })
  } catch (err) {
    throw new UserError(t().remote.access.unreachable, { cause: err })
  }
  if (response.status === 401 || response.status === 403) throw new UserError(t().remote.access.rejected)
  if (!response.ok) throw new UserError(t().remote.access.serverError(response.status))
  if (response.status === 204) return null
  try {
    const body: unknown = await response.json()
    return body
  } catch {
    return invalid()
  }
}

const invalid = (): never => {
  throw new UserError(t().remote.access.invalidAnswer)
}

export async function registerDesktop(
  serverUrl: string,
  registrationToken: string,
  name: string
): Promise<RegisterDesktopResponse> {
  const raw = await call(
    serverUrl,
    REMOTE_HTTP.desktops,
    { method: 'POST', body: JSON.stringify({ name } satisfies RegisterDesktopRequest) },
    registrationToken
  )
  if (!isRecord(raw) || !isNonEmptyString(raw.desktopId) || !isNonEmptyString(raw.token)) return invalid()
  return { desktopId: raw.desktopId, token: raw.token }
}

export async function forgetDesktop(serverUrl: string, token: string): Promise<void> {
  await call(serverUrl, REMOTE_HTTP.desktopSelf, { method: 'DELETE' }, token)
}

export async function createPairing(serverUrl: string, token: string): Promise<PairingResponse> {
  const raw = await call(serverUrl, REMOTE_HTTP.pairings, { method: 'POST', body: '{}' }, token)
  if (!isRecord(raw) || !isNonEmptyString(raw.code) || !isFiniteNumber(raw.expiresAt) || !isNonEmptyString(raw.url))
    return invalid()
  return { code: raw.code, expiresAt: raw.expiresAt, url: raw.url }
}

function parseDevice(v: unknown): RemoteDevice | null {
  if (!isRecord(v) || !isNonEmptyString(v.id) || typeof v.name !== 'string' || !isFiniteNumber(v.createdAt)) return null
  return {
    id: v.id,
    name: v.name,
    createdAt: v.createdAt,
    lastSeenAt: isFiniteNumber(v.lastSeenAt) ? v.lastSeenAt : null,
    online: v.online === true,
    push: v.push === true
  }
}

export async function listDevices(serverUrl: string, token: string): Promise<RemoteDevice[]> {
  const raw = await call(serverUrl, REMOTE_HTTP.devices, { method: 'GET' }, token)
  if (!Array.isArray(raw)) return invalid()
  return raw.map(parseDevice).filter((d): d is RemoteDevice => d !== null)
}

export async function revokeDevice(serverUrl: string, token: string, id: string): Promise<void> {
  await call(serverUrl, `${REMOTE_HTTP.devices}/${encodeURIComponent(id)}`, { method: 'DELETE' }, token)
}
