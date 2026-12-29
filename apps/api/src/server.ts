import { existsSync, statSync } from 'node:fs'
import { STATUS_CODES } from 'node:http'
import { join } from 'node:path'
import fastifyCookie from '@fastify/cookie'
import fastifyRateLimit from '@fastify/rate-limit'
import fastifyWebsocket from '@fastify/websocket'
import Fastify, { LogController, type FastifyInstance } from 'fastify'
import { isRecord } from '@shared/guards'
import { REMOTE_HTTP } from '@shared/remote/http'
import { REMOTE_CLOSE, REMOTE_MAX_FRAME_BYTES, REMOTE_SOCKET_PATHS } from '@shared/remote/protocol'
import { cookieDevice, HttpError } from './auth'
import type { LogLevel, RelayConfig } from './config'
import type { RelayContext } from './context'
import { DEFAULT_TIMINGS, Hub, type HubTimings } from './hub'
import { PairingCodes } from './pairing'
import { createWebPushSender, PushNotifier, type PushSender } from './push'
import { registerRoutes } from './routes'
import { closeSocket } from './sockets'
import { RelayStore } from './store'
import { resolveVapidKeys } from './vapid'
import { CONTENT_SECURITY_POLICY, registerWebApp, wantsAppShell } from './webApp'

export interface ServerOptions {
  config: RelayConfig
  /** Wall clock (ms since the epoch) for pairing expiry and `lastSeenAt`. */
  now?: () => number
  pushSender?: PushSender
  logLevel?: LogLevel
  timings?: Partial<HubTimings>
  storeDebounceMs?: number
}

export interface RelayServer {
  app: FastifyInstance
  /** Where the server listens (`http://127.0.0.1:43210`), useful with port 0. */
  url: string
  /** Closes the sockets, stops listening and writes the state to disk. */
  close(): Promise<void>
}

const BODY_LIMIT = 16 * 1024
const GOING_AWAY = 1001
/** A peer that does not answer the close handshake in this time is cut off, so shutdown never hangs. */
const SHUTDOWN_GRACE_MS = 2_000
const REDACTED_LOG_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  'headers.authorization',
  'headers.cookie',
  'token'
]

export async function createServer(options: ServerOptions): Promise<RelayServer> {
  const { config } = options
  const now = options.now ?? Date.now
  const app = Fastify({
    logger: { level: options.logLevel ?? config.logLevel, redact: { paths: REDACTED_LOG_PATHS, censor: '[redacted]' } },
    trustProxy: typeof config.trustProxy === 'number' ? hopsWithin(config.trustProxy) : config.trustProxy,
    bodyLimit: BODY_LIMIT,
    // One line per request from the onResponse hook instead of Fastify's two.
    logController: new LogController({ disableRequestLogging: true })
  })
  try {
    const store = await RelayStore.open(config.dataDir, {
      log: app.log,
      ...(options.storeDebounceMs === undefined ? {} : { debounceMs: options.storeDebounceMs })
    })
    const vapid = await resolveVapidKeys(config.vapidKeys, config.dataDir, app.log)
    const sender = options.pushSender ?? createWebPushSender({ ...vapid, subject: config.vapidSubject })
    const hub = new Hub({
      store,
      notifier: new PushNotifier(store, sender, app.log),
      now,
      log: app.log,
      timings: { ...DEFAULT_TIMINGS, ...options.timings }
    })
    const ctx: RelayContext = {
      config,
      store,
      hub,
      pairings: new PairingCodes(now),
      now,
      vapidPublicKey: vapid.publicKey
    }

    configureHttp(app, config)
    await app.register(fastifyCookie)
    await app.register(fastifyRateLimit, { global: false })
    await app.register(fastifyWebsocket, {
      options: { maxPayload: REMOTE_MAX_FRAME_BYTES },
      preClose: (done) => {
        hub.close()
        for (const client of app.websocketServer.clients) {
          client.close(GOING_AWAY, 'server shutting down')
          setTimeout(() => client.terminate(), SHUTDOWN_GRACE_MS).unref()
        }
        done()
      }
    })

    registerRoutes(app, ctx)
    registerSockets(app, ctx)
    const shell = await registerStatic(app, config.webRoot)
    app.setNotFoundHandler((request, reply) => {
      if (shell && wantsAppShell(request)) return reply.sendFile('index.html')
      return reply.code(404).send({ error: STATUS_CODES[404] })
    })

    await app.listen({ port: config.port, host: config.host })
    let closing: Promise<void> | null = null
    return {
      app,
      url: listeningUrl(app),
      close: () =>
        (closing ??= (async () => {
          await app.close()
          // The sockets' close handlers (last seen times) run after `app.close()`: their changes go in the last write.
          await new Promise((resolve) => setImmediate(resolve))
          await store.close()
        })())
    }
  } catch (err) {
    await app.close()
    throw err
  }
}

function configureHttp(app: FastifyInstance, config: RelayConfig): void {
  // The default parser rejects an empty JSON body, but bodyless POST/DELETE still send the JSON type (CSRF guard).
  const parseJson = app.getDefaultJsonParser('error', 'error')
  app.removeContentTypeParser('application/json')
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (request, body, done) => {
    const text = typeof body === 'string' ? body : body.toString('utf8')
    if (text === '') done(null, undefined)
    else void parseJson(request, text, done)
  })

  app.setErrorHandler((err, request, reply) => {
    const code = isRecord(err) ? err.statusCode : undefined
    const status = typeof code === 'number' && code >= 400 && code < 600 ? code : 500
    if (status >= 500) request.log.error({ err }, 'request failed')
    return reply.code(status).send({ error: STATUS_CODES[status] ?? 'Error' })
  })

  const https = config.publicUrl.startsWith('https:')
  app.addHook('onSend', (request, reply, payload, done) => {
    reply.header('x-content-type-options', 'nosniff')
    reply.header('referrer-policy', 'no-referrer')
    reply.header('content-security-policy', CONTENT_SECURITY_POLICY)
    if (https) reply.header('strict-transport-security', 'max-age=31536000')
    if (request.url.startsWith('/api/')) reply.header('cache-control', 'no-store')
    done(null, payload)
  })

  app.addHook('onResponse', (request, reply, done) => {
    const path = request.url.split('?', 1)[0] ?? ''
    if (path !== REMOTE_HTTP.health) {
      const level = path.startsWith('/api/') ? 'info' : 'debug'
      request.log[level](
        { method: request.method, path, status: reply.statusCode, ms: Math.round(reply.elapsedTime) },
        'request'
      )
    }
    done()
  })
}

function registerSockets(app: FastifyInstance, ctx: RelayContext): void {
  app.get(
    REMOTE_SOCKET_PATHS.desktop,
    // Desktops reconnect with backoff: more than this per IP is a misbehaving or hostile client.
    { websocket: true, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    (socket) => ctx.hub.acceptDesktop(socket)
  )
  app.get(
    REMOTE_SOCKET_PATHS.web,
    {
      websocket: true,
      // Runs before the upgrade, so a rejected browser gets a plain HTTP error and never an open socket.
      preValidation: (request, _reply, done) => {
        if (request.headers.origin !== ctx.config.publicUrl) done(new HttpError(403))
        else if (!cookieDevice(ctx, request)) done(new HttpError(401))
        else done()
      }
    },
    (socket, request) => {
      const device = cookieDevice(ctx, request)
      if (device) ctx.hub.acceptWeb(socket, device)
      else closeSocket(socket, REMOTE_CLOSE.unauthorized, 'unauthorized')
    }
  )
}

/** Serves the built web app when there is one; resolves whether its `index.html` exists (the SPA fallback). */
async function registerStatic(app: FastifyInstance, webRoot: string | null): Promise<boolean> {
  if (webRoot === null) return false
  if (!existsSync(webRoot) || !statSync(webRoot).isDirectory()) {
    app.log.warn({ webRoot }, 'WEB_ROOT does not exist: the web app is not served')
    return false
  }
  await registerWebApp(app, webRoot)
  const shell = existsSync(join(webRoot, 'index.html'))
  if (!shell) app.log.warn({ webRoot }, 'WEB_ROOT has no index.html: client-side routes are not served')
  return shell
}

/** `TRUST_PROXY=<n>`: the n proxies closest to the relay are trusted (fastify only takes this as a function). */
function hopsWithin(hops: number): (address: string, hop: number) => boolean {
  return (_address, hop) => hop < hops
}

function listeningUrl(app: FastifyInstance): string {
  const address = app.server.address()
  if (address === null || typeof address === 'string') throw new Error('The relay is not listening on a TCP port')
  const host = address.address === '0.0.0.0' ? '127.0.0.1' : address.address === '::' ? '::1' : address.address
  return `http://${host.includes(':') ? `[${host}]` : host}:${address.port}`
}
