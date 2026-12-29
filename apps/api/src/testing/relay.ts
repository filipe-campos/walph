import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { REMOTE_HTTP, type PushSubscriptionRequest } from '@shared/remote/http'
import { REMOTE_PROTOCOL_VERSION, REMOTE_SOCKET_PATHS } from '@shared/remote/protocol'
import type { RelayConfig } from '../config'
import type { HubTimings } from '../hub'
import type { PushPayload } from '@shared/remote/types'
import type { PushOptions, PushSender } from '../push'
import { createServer, type RelayServer } from '../server'
import { TestSocket, type Frame } from './socket'

export const REGISTRATION_TOKEN = 'registration-token-for-the-tests-0123456789'
export const PUBLIC_URL = 'https://relay.test'

export interface SentPush {
  subscription: PushSubscriptionRequest
  payload: PushPayload
  options: PushOptions
}

export interface RequestOptions {
  token?: string
  cookie?: string
  body?: unknown
  /** Defaults to PUBLIC_URL; `null` sends none. */
  origin?: string | null
  /** Defaults to `application/json`; `null` sends none. */
  contentType?: string | null
}

export interface StartOptions {
  dataDir?: string
  config?: Partial<RelayConfig>
  timings?: Partial<HubTimings>
}

/** A relay listening on a random port with a temporary data folder, a fake clock and a recording push sender. */
export class TestRelay {
  readonly pushes: SentPush[] = []
  /** What the fake push service answers. */
  pushStatus = 201
  time = Date.UTC(2026, 0, 1)
  private readonly sockets = new Set<TestSocket>()
  server!: RelayServer

  private constructor(
    readonly dataDir: string,
    private readonly ownsDataDir: boolean
  ) {}

  static async start(options: StartOptions = {}): Promise<TestRelay> {
    const dataDir = options.dataDir ?? (await mkdtemp(join(tmpdir(), 'walph-relay-')))
    const relay = new TestRelay(dataDir, options.dataDir === undefined)
    const pushSender: PushSender = {
      send: (subscription, payload, pushOptions) => {
        relay.pushes.push({ subscription, payload, options: pushOptions })
        return Promise.resolve(relay.pushStatus)
      }
    }
    relay.server = await createServer({
      config: {
        port: 0,
        host: '127.0.0.1',
        publicUrl: PUBLIC_URL,
        registrationToken: REGISTRATION_TOKEN,
        dataDir,
        webRoot: null,
        vapidKeys: null,
        vapidSubject: 'mailto:walph@relay.test',
        secureCookie: true,
        trustProxy: false,
        logLevel: 'silent',
        ...options.config
      },
      now: () => relay.time,
      pushSender,
      timings: options.timings ?? {},
      storeDebounceMs: 10
    })
    return relay
  }

  get url(): string {
    return this.server.url
  }

  request(method: string, path: string, options: RequestOptions = {}): Promise<Response> {
    const headers: Record<string, string> = {}
    const origin = options.origin === undefined ? PUBLIC_URL : options.origin
    const contentType = options.contentType === undefined ? 'application/json' : options.contentType
    if (origin !== null) headers.origin = origin
    if (contentType !== null) headers['content-type'] = contentType
    if (options.token) headers.authorization = `Bearer ${options.token}`
    if (options.cookie) headers.cookie = options.cookie
    const body = options.body === undefined ? undefined : JSON.stringify(options.body)
    return fetch(`${this.url}${path}`, { method, headers, ...(body === undefined ? {} : { body }) })
  }

  async register(name = 'Workstation'): Promise<{ desktopId: string; token: string }> {
    const response = await this.request('POST', REMOTE_HTTP.desktops, { token: REGISTRATION_TOKEN, body: { name } })
    if (response.status !== 200) throw new Error(`registration failed: ${response.status}`)
    return (await response.json()) as { desktopId: string; token: string }
  }

  async pairingCode(desktopToken: string): Promise<string> {
    const response = await this.request('POST', REMOTE_HTTP.pairings, { token: desktopToken })
    return ((await response.json()) as { code: string }).code
  }

  /** Pairs a new device through a code of the desktop; `cookie` is ready for the Cookie header. */
  async pair(desktopToken: string, deviceName = 'Phone'): Promise<{ deviceId: string; cookie: string }> {
    const code = await this.pairingCode(desktopToken)
    const response = await this.request('POST', REMOTE_HTTP.redeem, { body: { code, deviceName } })
    if (response.status !== 200) throw new Error(`redeem failed: ${response.status}`)
    const cookie = response.headers.getSetCookie()[0]?.split(';')[0] ?? ''
    return { ...((await response.json()) as { deviceId: string }), cookie }
  }

  async connectDesktop(token: string, hello: Record<string, unknown> = {}): Promise<TestSocket> {
    const socket = await this.track(TestSocket.open(this.wsUrl(REMOTE_SOCKET_PATHS.desktop)))
    socket.send({
      t: 'hello',
      v: REMOTE_PROTOCOL_VERSION,
      token,
      name: 'Workstation',
      appVersion: '1.0.0',
      platform: 'darwin',
      ...hello
    })
    return socket
  }

  /** A desktop past its welcome, with the interest sent right after it already taken. */
  async onlineDesktop(token: string): Promise<{ socket: TestSocket; welcome: Frame; interest: Frame }> {
    const socket = await this.connectDesktop(token)
    const welcome = await socket.nextOf('welcome')
    const interest = await socket.nextOf('interest')
    return { socket, welcome, interest }
  }

  /** A web client past its hello. */
  async connectWeb(cookie: string): Promise<{ socket: TestSocket; hello: Frame }> {
    const socket = await this.track(
      TestSocket.open(this.wsUrl(REMOTE_SOCKET_PATHS.web), { cookie, origin: PUBLIC_URL })
    )
    return { socket, hello: await socket.nextOf('hello') }
  }

  wsUrl(path: string): string {
    return `${this.url.replace(/^http/, 'ws')}${path}`
  }

  async track(opening: Promise<TestSocket>): Promise<TestSocket> {
    const socket = await opening
    this.sockets.add(socket)
    return socket
  }

  /** Stops the server; the data folder stays when `keepData` (to start another relay on it). */
  async stop({ keepData = false } = {}): Promise<void> {
    for (const socket of this.sockets) socket.ws.terminate()
    await this.server.close()
    if (this.ownsDataDir && !keepData) await rm(this.dataDir, { recursive: true, force: true })
  }
}

/** Retries `check` until it stops throwing (state reached through I/O the test cannot await directly). */
export async function eventually<T>(check: () => T | Promise<T>, timeoutMs = 2_000): Promise<T> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    try {
      return await check()
    } catch (err) {
      if (Date.now() > deadline) throw err
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
  }
}
