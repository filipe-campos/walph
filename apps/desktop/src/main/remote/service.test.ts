import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ConnectionHooks } from './connection'

const h = vi.hoisted(() => ({
  settings: { 'remote.enabled': false, 'remote.serverUrl': '' },
  settingsListener: null as (() => void) | null,
  stored: null as null | { serverUrl: string; desktopId: string; token: string },
  connections: [] as Array<{
    url: string
    hooks: ConnectionHooks
    sent: unknown[]
    started: boolean
    stopped: boolean
  }>,
  forgot: [] as string[]
}))

vi.mock('electron', () => ({ app: { getVersion: () => '1.2.3' }, powerMonitor: { on: vi.fn() } }))
vi.mock('../settings/state', () => ({
  getUserSettings: () => h.settings,
  onSettingsChange: (l: () => void) => (h.settingsListener = l)
}))
vi.mock('./credentials', () => ({
  canStoreCredentials: async () => true,
  loadCredentials: async () => h.stored,
  saveCredentials: async (c: typeof h.stored) => void (h.stored = c),
  clearCredentials: async () => void (h.stored = null)
}))
vi.mock('./connection', () => ({
  RelayConnection: class {
    record: (typeof h.connections)[number]
    constructor(url: string, _hello: unknown, hooks: ConnectionHooks) {
      this.record = { url, hooks, sent: [], started: false, stopped: false }
      h.connections.push(this.record)
    }
    start(): void {
      this.record.started = true
    }
    stop(): void {
      this.record.stopped = true
    }
    send(frame: unknown): boolean {
      this.record.sent.push(frame)
      return true
    }
    sendText(text: string): boolean {
      return this.send(JSON.parse(text))
    }
    reconnectNow(): void {}
  }
}))
vi.mock('./events', () => ({
  startRemoteEvents: () => ({ setInterest: vi.fn(), sendWorkspaces: vi.fn(), stop: vi.fn() })
}))
vi.mock('./notifications', () => ({ startRemoteNotifications: () => () => undefined }))
vi.mock('./leases', () => ({ registerRemoteLeases: vi.fn() }))
vi.mock('./dispatcher', () => ({
  createDesktopRpcHandlers: () => ({
    workspaces: async () => [{ id: 'w1' }],
    // A handler that throws synchronously, like the ones that only read state.
    snapshot: () => {
      throw new Error('boom')
    }
  })
}))
vi.mock('./relayHttp', () => ({
  registerDesktop: async () => ({ desktopId: 'd1', token: 'tk' }),
  forgetDesktop: async (_url: string, token: string) => void h.forgot.push(token),
  createPairing: async () => ({ code: 'ABCD-EFGH', expiresAt: 1, url: 'u' }),
  listDevices: async () => [],
  revokeDevice: async () => undefined
}))

const service = await import('./service')
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))
const changeSettings = (patch: Record<string, unknown>): void => {
  Object.assign(h.settings, patch)
  h.settingsListener?.()
}

beforeEach(() => {
  h.connections = []
})

describe('remote service', () => {
  it('walks off → unconfigured → unregistered → connected, answers rpc, then forgets', async () => {
    service.startRemote()
    await flush()
    // Off: the keychain is not even probed.
    expect(service.remoteStatus()).toMatchObject({ state: 'off', secureStorage: false })

    changeSettings({ 'remote.enabled': true })
    await flush()
    expect(service.remoteStatus()).toMatchObject({ state: 'unconfigured', secureStorage: true })
    changeSettings({ 'remote.serverUrl': 'https://relay.test' })
    expect(service.remoteStatus().state).toBe('unregistered')
    await expect(service.pairRemote()).rejects.toThrow()

    const status = await service.registerRemote('registration-token')
    expect(status.state).toBe('connecting')
    expect(h.stored).toEqual({ serverUrl: 'https://relay.test', desktopId: 'd1', token: 'tk' })
    const connection = h.connections.at(-1)
    expect(connection).toMatchObject({ url: 'wss://relay.test/ws/desktop', started: true })

    connection?.hooks.onState('connected')
    expect(service.remoteStatus().state).toBe('connected')
    await expect(service.pairRemote()).resolves.toMatchObject({ code: 'ABCD-EFGH' })

    connection?.hooks.onRpc('r1', 'workspaces', [])
    connection?.hooks.onRpc('r2', 'nope', [])
    connection?.hooks.onRpc('r3', 'snapshot', [])
    await flush()
    expect(
      [...(connection?.sent ?? [])].sort((a, b) =>
        String((a as { rpcId: string }).rpcId).localeCompare((b as { rpcId: string }).rpcId)
      )
    ).toEqual([
      { t: 'result', rpcId: 'r1', ok: true, value: [{ id: 'w1' }] },
      { t: 'result', rpcId: 'r2', ok: false, error: expect.objectContaining({ code: 'badRequest' }) },
      { t: 'result', rpcId: 'r3', ok: false, error: expect.objectContaining({ code: 'unexpected' }) }
    ])

    connection?.hooks.onState('closed', { fatal: true, closeCode: 4401 })
    expect(service.remoteStatus()).toMatchObject({ state: 'error', error: expect.any(String) })

    await expect(service.forgetRemote()).resolves.toMatchObject({ state: 'unregistered' })
    expect(h.forgot).toEqual(['tk'])
    expect(h.stored).toBeNull()

    changeSettings({ 'remote.enabled': false })
    expect(service.remoteStatus().state).toBe('off')
    service.stopRemote()
  })
})
