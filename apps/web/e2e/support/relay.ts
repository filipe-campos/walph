// The real relay, in process, serving the built web app: what the browser under test talks to.
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { PushSubscriptionRequest } from '@shared/remote/http'
import type { PushPayload } from '@shared/remote/types'
import { parseConfig } from '../../../api/src/config'
import type { PushOptions, PushSender } from '../../../api/src/push'
import { createServer, type RelayServer } from '../../../api/src/server'

export const REGISTRATION_TOKEN = 'e2e-registration-token-0123456789abcdef'

export const DEFAULT_WEB_ROOT = resolve(import.meta.dirname, '../../dist')

export interface SentPush {
  subscription: PushSubscriptionRequest
  payload: PushPayload
  options: PushOptions
}

export interface TestRelay {
  /** `http://127.0.0.1:<port>`: also the `PUBLIC_URL`, so it is the origin the relay accepts. */
  url: string
  registrationToken: string
  pushes: SentPush[]
  /** A distinct client address per call (sent as `X-Forwarded-For`), so the per-address rate limits never pile up. */
  nextClientAddress(): string
  stop(): Promise<void>
}

function freePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const probe = createNetServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address()
      const port = typeof address === 'object' && address ? address.port : 0
      probe.close(() => resolvePort(port))
    })
  })
}

export async function startRelay(options: { webRoot?: string } = {}): Promise<TestRelay> {
  const webRoot = options.webRoot ?? DEFAULT_WEB_ROOT
  if (!existsSync(join(webRoot, 'index.html'))) {
    throw new Error(
      `${join(webRoot, 'index.html')} not found: build the web app first (pnpm --filter @walph/web build).`
    )
  }
  const port = await freePort()
  const url = `http://127.0.0.1:${port}`
  const dataDir = await mkdtemp(join(tmpdir(), 'walph-web-e2e-'))
  const pushes: SentPush[] = []
  const pushSender: PushSender = {
    send: (subscription, payload, pushOptions) => {
      pushes.push({ subscription, payload, options: pushOptions })
      return Promise.resolve(201)
    }
  }
  let server: RelayServer
  try {
    server = await createServer({
      config: parseConfig({
        PUBLIC_URL: url,
        REGISTRATION_TOKEN,
        DATA_DIR: dataDir,
        WEB_ROOT: webRoot,
        HOST: '127.0.0.1',
        PORT: String(port),
        LOG_LEVEL: 'silent',
        TRUST_PROXY: 'true'
      }),
      pushSender,
      storeDebounceMs: 10
    })
  } catch (err) {
    await rm(dataDir, { recursive: true, force: true })
    throw err
  }
  let clients = 0
  return {
    url,
    registrationToken: REGISTRATION_TOKEN,
    pushes,
    nextClientAddress: () => {
      clients += 1
      return `10.0.${(clients >> 8) & 255}.${clients & 255}`
    },
    stop: async () => {
      await server.close()
      await rm(dataDir, { recursive: true, force: true })
    }
  }
}
