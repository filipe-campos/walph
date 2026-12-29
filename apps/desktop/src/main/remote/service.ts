// Remote access of this desktop: follows the user settings (`remote.enabled`, `remote.serverUrl`), keeps the
// registration with the relay, the connection, the event stream and the pushes, and reports one `RemoteStatus`.
// App-wide, not per view: it serves every workspace of every window.

import { app, powerMonitor } from 'electron'
import { hostname } from 'node:os'
import { t } from '@shared/i18n'
import { parseServerUrl, relayUrl, type PairingResponse, type RemoteDevice } from '@shared/remote/http'
import { REMOTE_CLOSE, REMOTE_MAX_FRAME_BYTES, REMOTE_SOCKET_PATHS, type DesktopToRelay } from '@shared/remote/protocol'
import { isDesktopRpcMethod } from '@shared/remote/rpc'
import type { RemoteConnectionState, RemoteStatus } from '@shared/types'
import { UserError } from '../errors'
import { createLog } from '../log'
import { getUserSettings, onSettingsChange } from '../settings/state'
import { createEmitter } from '../util/emitter'
import { RelayConnection, type ConnectionState } from './connection'
import {
  canStoreCredentials,
  clearCredentials,
  loadCredentials,
  saveCredentials,
  type RemoteCredentials
} from './credentials'
import { createDesktopRpcHandlers, type DesktopRpcHandlers } from './dispatcher'
import { RemoteFailure, toRemoteError } from './errors'
import { startRemoteEvents, type RemoteEventStream } from './events'
import { registerRemoteLeases } from './leases'
import { startRemoteNotifications } from './notifications'
import { createPairing, forgetDesktop, listDevices, registerDesktop, revokeDevice } from './relayHttp'

const log = createLog('remote')

const statusEvents = createEmitter<[RemoteStatus]>('remote')
export const onRemoteStatus = statusEvents.on

interface Session {
  connection: RelayConnection
  stream: RemoteEventStream
  stopPush: () => void
}

let started = false
let credentials: RemoteCredentials | null = null
let session: Session | null = null
let connectionState: ConnectionState | null = null
let fatalError: string | null = null
let handlers: DesktopRpcHandlers | null = null
let seq = 0
let lastConfig = ''
let secureStorage = false

/** A little under the relay's limit: the JSON envelope of the relay adds the device id and the desktop id. */
const FRAME_BUDGET = REMOTE_MAX_FRAME_BYTES - 64 * 1024

const desktopName = (): string => hostname().replace(/\.local$/, '') || 'Walph'

function config(): { enabled: boolean; serverUrl: string } {
  const settings = getUserSettings()
  return { enabled: settings['remote.enabled'], serverUrl: settings['remote.serverUrl'] }
}

/** The credentials only count for the relay they were made for. */
function credentialsFor(serverUrl: string): RemoteCredentials | null {
  return credentials && credentials.serverUrl === serverUrl ? credentials : null
}

function state(): RemoteConnectionState {
  const { enabled, serverUrl } = config()
  if (!enabled) return 'off'
  if (!serverUrl || !parseServerUrl(serverUrl)) return 'unconfigured'
  if (!credentialsFor(serverUrl)) return fatalError ? 'error' : 'unregistered'
  if (fatalError) return 'error'
  return connectionState === 'connected' ? 'connected' : 'connecting'
}

export function remoteStatus(): RemoteStatus {
  const current = state()
  return {
    state: current,
    serverUrl: config().serverUrl,
    desktopName: desktopName(),
    error: current === 'error' ? fatalError : null,
    secureStorage
  }
}

const announce = (): void => statusEvents.emit(remoteStatus())

function closeReason(code: number): string {
  if (code === REMOTE_CLOSE.replaced) return t().remote.access.replaced
  if (code === REMOTE_CLOSE.badProtocol) return t().remote.access.badProtocol
  return t().remote.access.rejected
}

function stopSession(): void {
  if (!session) return
  session.stopPush()
  session.stream.stop()
  session.connection.stop()
  session = null
  connectionState = null
}

function startSession(serverUrl: string, creds: RemoteCredentials): void {
  handlers ??= createDesktopRpcHandlers()
  const rpc = handlers
  let connection: RelayConnection | null = null
  const send = (frame: DesktopToRelay): boolean => {
    const text = JSON.stringify(frame)
    if (Buffer.byteLength(text) <= FRAME_BUDGET) return connection?.sendText(text) ?? false
    // Over the relay's limit the whole connection would drop: an answer becomes an error, an event is skipped.
    log.warn(`frame too large for the relay (${frame.t}): not sent`)
    if (frame.t !== 'result') return false
    return (
      connection?.send({
        t: 'result',
        rpcId: frame.rpcId,
        ok: false,
        error: { code: 'tooLarge', message: t().remote.host.tooLarge }
      }) ?? false
    )
  }
  const stream = startRemoteEvents((event) => send({ t: 'event', seq: ++seq, event }))
  connection = new RelayConnection(
    relayUrl(serverUrl, REMOTE_SOCKET_PATHS.desktop, true),
    { token: creds.token, name: desktopName(), appVersion: app.getVersion(), platform: process.platform },
    {
      onState: (next, detail) => {
        connectionState = next
        if (next !== 'connected') stream.setInterest([])
        if (detail?.fatal) {
          fatalError = closeReason(detail.closeCode)
          log.warn(`relay refused the desktop (close ${detail.closeCode})`)
        }
        announce()
      },
      onWelcome: () => stream.sendWorkspaces(),
      onInterest: (targets) => stream.setInterest(targets),
      onRpc: (rpcId, method, args) => {
        // Inside `then`: a handler that throws before returning its promise still becomes an error result.
        const run = Promise.resolve().then(() => {
          if (!isDesktopRpcMethod(method)) throw new RemoteFailure('badRequest', t().remote.host.badRequest)
          return (rpc[method] as (...a: unknown[]) => Promise<unknown>)(...args)
        })
        run.then(
          (value) => send({ t: 'result', rpcId, ok: true, value: value ?? null }),
          (err: unknown) => send({ t: 'result', rpcId, ok: false, error: toRemoteError(method, err) })
        )
      }
    }
  )
  const stopPush = startRemoteNotifications((push) => send({ t: 'push', push }))
  session = { connection, stream, stopPush }
  connection.start()
}

let loading: Promise<void> | null = null

/** Reads the credentials (and probes the keychain) the first time remote access is on, never before. */
function loadOnce(): Promise<void> {
  loading ??= Promise.all([loadCredentials(), canStoreCredentials()]).then(([loaded, canStore]) => {
    credentials = loaded
    secureStorage = canStore
  })
  return loading
}

/** Brings the session in line with the settings and the credentials. */
function reconcile(): void {
  const { enabled, serverUrl } = config()
  if (enabled && !loading) {
    void loadOnce().then(reconcile)
    return
  }
  const creds = enabled && parseServerUrl(serverUrl) ? credentialsFor(serverUrl) : null
  if (!creds || fatalError) stopSession()
  else if (!session) startSession(serverUrl, creds)
  announce()
}

export function startRemote(): void {
  if (started) return
  started = true
  registerRemoteLeases()
  // Settings arrive per view; only a change of the remote keys matters here.
  onSettingsChange(() => {
    const next = JSON.stringify(config())
    if (next === lastConfig) return
    lastConfig = next
    fatalError = null
    stopSession()
    reconcile()
  })
  powerMonitor.on('resume', () => session?.connection.reconnectNow())
  lastConfig = JSON.stringify(config())
  reconcile()
}

/** `will-quit`: closes the socket so the relay marks the desktop offline right away. */
export function stopRemote(): void {
  stopSession()
}

function requireServer(): string {
  const { serverUrl } = config()
  if (!parseServerUrl(serverUrl)) throw new UserError(t().remote.access.noServer)
  return serverUrl
}

function requireCredentials(): RemoteCredentials {
  const creds = credentialsFor(requireServer())
  if (!creds) throw new UserError(t().remote.access.notRegistered)
  return creds
}

export async function registerRemote(registrationToken: string): Promise<RemoteStatus> {
  const serverUrl = requireServer()
  await loadOnce()
  if (!(await canStoreCredentials())) throw new UserError(t().remote.access.noKeychain)
  const { desktopId, token } = await registerDesktop(serverUrl, registrationToken, desktopName())
  credentials = { serverUrl, desktopId, token }
  await saveCredentials(credentials)
  fatalError = null
  stopSession()
  reconcile()
  return remoteStatus()
}

export async function pairRemote(): Promise<PairingResponse> {
  const creds = requireCredentials()
  return createPairing(creds.serverUrl, creds.token)
}

export async function remoteDevices(): Promise<RemoteDevice[]> {
  const creds = requireCredentials()
  return listDevices(creds.serverUrl, creds.token)
}

export async function revokeRemoteDevice(id: string): Promise<RemoteDevice[]> {
  const creds = requireCredentials()
  await revokeDevice(creds.serverUrl, creds.token, id)
  return listDevices(creds.serverUrl, creds.token)
}

export async function forgetRemote(): Promise<RemoteStatus> {
  const creds = credentials
  stopSession()
  credentials = null
  fatalError = null
  await clearCredentials()
  // Best effort: the relay may be gone or the registration already revoked.
  if (creds) await forgetDesktop(creds.serverUrl, creds.token).catch(() => undefined)
  reconcile()
  return remoteStatus()
}
