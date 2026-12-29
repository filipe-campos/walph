import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { closeMcp, mcpHost, openMcp } from './mcpActions'
import { RpcError } from './remote/socket'
import { get, set } from './store'
import { installFakeLink, resetStore } from './test/helpers'

const scope = { desktopId: 'd1', workspaceId: 'w1' }
const server = { name: 'git', status: 'connected' as const, scope: 'user', editable: true, tools: [] }

beforeEach(() => {
  resetStore()
  set({ boot: 'ready', link: 'open' })
})
afterEach(resetStore)

describe('openMcp', () => {
  it('opens and closes the manager of a conversation', () => {
    openMcp(scope, 'c1')
    expect(get().mcp).toEqual({ scope, conversationId: 'c1' })
    closeMcp()
    expect(get().mcp).toBeNull()
  })
})

describe('mcpHost', () => {
  it('forwards each call to the desktop of the conversation with its workspace and id in front', async () => {
    const link = installFakeLink({
      mcpStatus: () => [server],
      mcpToggle: () => [server],
      mcpReconnect: () => [server],
      mcpAuthenticate: () => ({ authUrl: 'https://auth.example', awaitingCallback: true }),
      mcpSubmitCallback: () => [server],
      mcpClearAuth: () => [server],
      mcpAdd: () => [server],
      mcpRemove: () => []
    })
    const host = mcpHost(scope, 'c1', vi.fn())
    expect(await host.status()).toEqual([server])
    await host.toggle('git', false)
    await host.reconnect('git')
    expect(await host.authenticate('git')).toEqual({ authUrl: 'https://auth.example', awaitingCallback: true })
    await host.submitCallback('git', 'http://localhost/cb?code=1')
    await host.clearAuth('git')
    const input = { name: 'x', scope: 'local' as const, transport: 'stdio' as const, command: 'x', args: [] }
    expect(await host.add(input)).toEqual({ servers: [server] })
    await host.remove('git', 'user')
    expect(link.calls.map((c) => [c.method, ...c.args])).toEqual([
      ['mcpStatus', 'w1', 'c1'],
      ['mcpToggle', 'w1', 'c1', 'git', false],
      ['mcpReconnect', 'w1', 'c1', 'git'],
      ['mcpAuthenticate', 'w1', 'c1', 'git'],
      ['mcpSubmitCallback', 'w1', 'c1', 'git', 'http://localhost/cb?code=1'],
      ['mcpClearAuth', 'w1', 'c1', 'git'],
      ['mcpAdd', 'w1', 'c1', input],
      ['mcpRemove', 'w1', 'c1', 'git', 'user']
    ])
  })

  it('opens the sign-in page on this device', () => {
    const open = vi.fn()
    installFakeLink()
    mcpHost(scope, 'c1', open).openUrl?.('https://auth.example')
    expect(open).toHaveBeenCalledWith('https://auth.example')
  })

  it('tells the person about a failure and answers null, except when it is quiet', async () => {
    installFakeLink({
      mcpStatus: () => {
        throw new RpcError({ code: 'user', message: 'No servers' })
      }
    })
    const host = mcpHost(scope, 'c1', vi.fn())
    expect(await host.status(true)).toBeNull()
    expect(get().toasts).toEqual([])
    expect(await host.status()).toBeNull()
    expect(get().toasts[0]).toMatchObject({ tone: 'error', text: 'Claude: No servers' })
  })

  it('returns the error of an add instead of telling the person, for the form to show', async () => {
    installFakeLink({
      mcpAdd: () => {
        throw new RpcError({ code: 'user', message: 'Name already used' })
      }
    })
    const host = mcpHost(scope, 'c1', vi.fn())
    const input = { name: 'x', scope: 'local' as const, transport: 'stdio' as const, command: 'x', args: [] }
    expect(await host.add(input)).toEqual({ error: 'Name already used' })
    expect(get().toasts).toEqual([])
  })
})
