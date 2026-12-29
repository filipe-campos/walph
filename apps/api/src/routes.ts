import type { FastifyInstance } from 'fastify'
import { isRecord } from '@shared/guards'
import {
  formatPairingCode,
  normalizePairingCode,
  parsePushSubscription,
  REMOTE_HTTP,
  type PairingResponse,
  type PushKeyResponse,
  type RedeemResponse,
  type RegisterDesktopResponse,
  type RemoteDevice
} from '@shared/remote/http'
import { REMOTE_CLOSE } from '@shared/remote/protocol'
import {
  assertSameSite,
  bearerToken,
  clearDeviceCookie,
  cookieDevice,
  HttpError,
  requireCaller,
  requireDesktop,
  requireDevice,
  revokeDevice,
  setDeviceCookie
} from './auth'
import type { RelayContext } from './context'
import { cleanName } from './names'
import type { DeviceRecord } from './store'
import { hashToken, newId, newToken, secretsEqual } from './tokens'

const REGISTER_LIMIT = { max: 10, timeWindow: 60_000 }
/** A code has 40 bits and lives 5 minutes: this keeps guessing hopeless while leaving room for typos. */
const REDEEM_LIMIT = { max: 10, timeWindow: 5 * 60_000 }

export function registerRoutes(app: FastifyInstance, ctx: RelayContext): void {
  const { config, store, hub, pairings, now } = ctx

  const toRemoteDevice = (device: Readonly<DeviceRecord>): RemoteDevice => ({
    id: device.id,
    name: device.name,
    createdAt: device.createdAt,
    lastSeenAt: device.lastSeenAt,
    online: hub.isDeviceOnline(device.id),
    push: device.push !== null
  })

  app.get(REMOTE_HTTP.health, () => ({ ok: true }))

  app.post(REMOTE_HTTP.desktops, { config: { rateLimit: REGISTER_LIMIT } }, (request): RegisterDesktopResponse => {
    const token = bearerToken(request)
    if (token === null || !secretsEqual(token, config.registrationToken)) throw new HttpError(401)
    const body = request.body
    if (!isRecord(body) || typeof body.name !== 'string') throw new HttpError(400)
    const desktopToken = newToken()
    const desktop = {
      id: newId(),
      name: cleanName(body.name, 'Desktop'),
      tokenHash: hashToken(desktopToken),
      createdAt: now(),
      lastSeenAt: null,
      platform: null,
      appVersion: null
    }
    store.desktops.add(desktop)
    hub.broadcastDesktops()
    request.log.info({ desktopId: desktop.id }, 'desktop registered')
    return { desktopId: desktop.id, token: desktopToken }
  })

  app.delete(REMOTE_HTTP.desktopSelf, (request, reply) => {
    const desktop = requireDesktop(ctx, request)
    store.desktops.delete(desktop.id)
    pairings.dropDesktop(desktop.id)
    hub.disconnectDesktop(desktop.id, REMOTE_CLOSE.revoked, 'unregistered')
    hub.broadcastDesktops()
    request.log.info({ desktopId: desktop.id }, 'desktop unregistered')
    return reply.code(204).send()
  })

  app.post(REMOTE_HTTP.pairings, (request): PairingResponse => {
    const desktop = requireDesktop(ctx, request)
    const { code, expiresAt } = pairings.create(desktop.id)
    return { code: formatPairingCode(code), expiresAt, url: `${config.publicUrl}/pair#${code}` }
  })

  app.post(REMOTE_HTTP.redeem, { config: { rateLimit: REDEEM_LIMIT } }, (request, reply): RedeemResponse => {
    assertSameSite(ctx, request)
    const body = request.body
    if (!isRecord(body) || typeof body.code !== 'string') throw new HttpError(400)
    const code = normalizePairingCode(body.code)
    const desktopId = code === null ? null : pairings.redeem(code)
    if (desktopId === null || !store.desktops.get(desktopId)) throw new HttpError(400)
    // Pairing a browser again replaces its previous device instead of leaving a stale one behind.
    const previous = cookieDevice(ctx, request)
    if (previous) revokeDevice(ctx, previous.id)
    const token = newToken()
    const at = now()
    const device: DeviceRecord = {
      id: newId(),
      name: cleanName(body.deviceName, 'Browser'),
      tokenHash: hashToken(token),
      createdAt: at,
      lastSeenAt: at,
      push: null
    }
    store.devices.add(device)
    setDeviceCookie(ctx, reply, token)
    request.log.info({ deviceId: device.id, desktopId }, 'device paired')
    return { deviceId: device.id }
  })

  app.get(REMOTE_HTTP.devices, (request): RemoteDevice[] => {
    requireCaller(ctx, request)
    return store.devices.list().map(toRemoteDevice)
  })

  app.delete(`${REMOTE_HTTP.devices}/:id`, (request, reply) => {
    const caller = requireCaller(ctx, request)
    const id = isRecord(request.params) ? request.params.id : undefined
    if (typeof id !== 'string' || !revokeDevice(ctx, id)) throw new HttpError(404)
    if (caller.kind === 'device' && caller.device.id === id) clearDeviceCookie(ctx, reply)
    request.log.info({ deviceId: id }, 'device revoked')
    return reply.code(204).send()
  })

  app.get(REMOTE_HTTP.me, (request): RemoteDevice => toRemoteDevice(requireDevice(ctx, request)))

  app.post(REMOTE_HTTP.logout, (request, reply) => {
    const device = requireDevice(ctx, request)
    revokeDevice(ctx, device.id)
    clearDeviceCookie(ctx, reply)
    request.log.info({ deviceId: device.id }, 'device logged out')
    return reply.code(204).send()
  })

  app.get(REMOTE_HTTP.pushKey, (): PushKeyResponse => ({ publicKey: ctx.vapidPublicKey }))

  app.post(REMOTE_HTTP.pushSubscription, (request, reply) => {
    const device = requireDevice(ctx, request)
    const push = parsePushSubscription(request.body)
    if (!push) throw new HttpError(400)
    // One browser subscription belongs to one device: a stale device with the same endpoint would push twice.
    for (const other of store.devices.list()) {
      if (other.id !== device.id && other.push?.endpoint === push.endpoint)
        store.devices.update(other.id, { push: null })
    }
    store.devices.update(device.id, { push })
    return reply.code(204).send()
  })

  app.delete(REMOTE_HTTP.pushSubscription, (request, reply) => {
    const device = requireDevice(ctx, request)
    store.devices.update(device.id, { push: null })
    return reply.code(204).send()
  })
}
