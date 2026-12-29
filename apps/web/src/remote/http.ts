// The relay HTTP calls of the web app. The device cookie authenticates them; state-changing calls send JSON so the
// relay can tell them from a cross-site form.

import {
  REMOTE_HTTP,
  type PushKeyResponse,
  type PushSubscriptionRequest,
  type RedeemRequest,
  type RedeemResponse,
  type RemoteDevice
} from '@shared/remote/http'

export class HttpError extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`)
  }
}

async function request<T>(path: string, init: { method?: string; body?: string } = {}): Promise<T> {
  const response = await fetch(path, {
    ...init,
    credentials: 'same-origin',
    ...(init.body === undefined ? {} : { headers: { 'Content-Type': 'application/json' } })
  })
  if (!response.ok) throw new HttpError(response.status)
  return (response.status === 204 ? null : await response.json()) as T
}

/** The paired device, or `null` when this browser is not paired (no cookie, revoked, expired). */
export async function currentDevice(): Promise<RemoteDevice | null> {
  try {
    return await request<RemoteDevice>(REMOTE_HTTP.me)
  } catch (err) {
    if (err instanceof HttpError && err.status === 401) return null
    throw err
  }
}

export const redeemPairing = (code: string, deviceName: string): Promise<RedeemResponse> =>
  request<RedeemResponse>(REMOTE_HTTP.redeem, {
    method: 'POST',
    body: JSON.stringify({ code, deviceName } satisfies RedeemRequest)
  })

export const logout = (): Promise<void> => request<void>(REMOTE_HTTP.logout, { method: 'POST', body: '{}' })

export const listDevices = (): Promise<RemoteDevice[]> => request<RemoteDevice[]>(REMOTE_HTTP.devices)

export const revokeDevice = (id: string): Promise<void> =>
  request<void>(`${REMOTE_HTTP.devices}/${encodeURIComponent(id)}`, { method: 'DELETE', body: '{}' })

export const pushKey = (): Promise<PushKeyResponse> => request<PushKeyResponse>(REMOTE_HTTP.pushKey)

export const savePushSubscription = (subscription: PushSubscriptionRequest): Promise<void> =>
  request<void>(REMOTE_HTTP.pushSubscription, { method: 'POST', body: JSON.stringify(subscription) })

export const deletePushSubscription = (): Promise<void> =>
  request<void>(REMOTE_HTTP.pushSubscription, { method: 'DELETE', body: '{}' })
