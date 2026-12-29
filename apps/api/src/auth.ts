import { STATUS_CODES } from 'node:http'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { REMOTE_CLOSE } from '@shared/remote/protocol'
import type { RelayContext } from './context'
import type { DesktopRecord, DeviceRecord } from './store'

const DEVICE_COOKIE = 'walph_device'
/** The longest lifetime browsers accept for a cookie. */
const DEVICE_COOKIE_MAX_AGE_S = 400 * 24 * 60 * 60

/** Thrown by a handler to answer with the status and its generic text, nothing else. */
export class HttpError extends Error {
  constructor(readonly statusCode: number) {
    super(STATUS_CODES[statusCode] ?? 'Error')
  }
}

export type Caller =
  { kind: 'desktop'; desktop: Readonly<DesktopRecord> } | { kind: 'device'; device: Readonly<DeviceRecord> }

export function bearerToken(request: FastifyRequest): string | null {
  const match = /^Bearer +(\S+)$/i.exec(request.headers.authorization ?? '')
  return match?.[1] ?? null
}

const deviceToken = (request: FastifyRequest): string | null => request.cookies[DEVICE_COOKIE] ?? null

function isJson(request: FastifyRequest): boolean {
  const type = request.headers['content-type'] ?? ''
  return type.split(';', 1)[0]?.trim().toLowerCase() === 'application/json'
}

/**
 * CSRF guard of the requests that change state on behalf of a cookie: a cross-site form cannot send JSON, and the
 * browser always sends `Origin` on these, so both must match.
 */
export function assertSameSite(ctx: RelayContext, request: FastifyRequest): void {
  if (!isJson(request) || request.headers.origin !== ctx.config.publicUrl) throw new HttpError(403)
}

const isUnsafe = (request: FastifyRequest): boolean => request.method !== 'GET' && request.method !== 'HEAD'

/** The device of the cookie, without CSRF checks nor bookkeeping. */
export function cookieDevice(ctx: RelayContext, request: FastifyRequest): Readonly<DeviceRecord> | undefined {
  const token = deviceToken(request)
  return token === null ? undefined : ctx.store.devices.byToken(token)
}

export function requireDesktop(ctx: RelayContext, request: FastifyRequest): Readonly<DesktopRecord> {
  const token = bearerToken(request)
  const desktop = token === null ? undefined : ctx.store.desktops.byToken(token)
  if (!desktop) throw new HttpError(401)
  return desktop
}

export function requireDevice(ctx: RelayContext, request: FastifyRequest): Readonly<DeviceRecord> {
  if (isUnsafe(request)) assertSameSite(ctx, request)
  const device = cookieDevice(ctx, request)
  if (!device) throw new HttpError(401)
  return ctx.store.devices.update(device.id, { lastSeenAt: ctx.now() }) ?? device
}

/** A desktop when the request carries a bearer token, the cookie's device otherwise. */
export function requireCaller(ctx: RelayContext, request: FastifyRequest): Caller {
  return bearerToken(request) === null
    ? { kind: 'device', device: requireDevice(ctx, request) }
    : { kind: 'desktop', desktop: requireDesktop(ctx, request) }
}

export function setDeviceCookie(ctx: RelayContext, reply: FastifyReply, token: string): void {
  reply.setCookie(DEVICE_COOKIE, token, {
    httpOnly: true,
    secure: ctx.config.secureCookie,
    sameSite: 'strict',
    path: '/',
    maxAge: DEVICE_COOKIE_MAX_AGE_S
  })
}

export function clearDeviceCookie(ctx: RelayContext, reply: FastifyReply): void {
  reply.clearCookie(DEVICE_COOKIE, { httpOnly: true, secure: ctx.config.secureCookie, sameSite: 'strict', path: '/' })
}

export function revokeDevice(ctx: RelayContext, deviceId: string): boolean {
  const deleted = ctx.store.devices.delete(deviceId)
  if (deleted) ctx.hub.disconnectDevice(deviceId, REMOTE_CLOSE.revoked, 'revoked')
  return deleted
}
