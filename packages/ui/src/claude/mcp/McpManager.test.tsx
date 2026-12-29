import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaudeMcpServer, ClaudeMcpStatus } from '@shared/types'
import { click, settle, typeInto, unmountAll } from '../../test/dom'
import { mountWithHosts } from '../../test/hosts'
import type { McpHost } from './mcpHost'
import { McpManager } from './McpManager'

const server = (
  name: string,
  status: ClaudeMcpStatus = 'connected',
  over: Partial<ClaudeMcpServer> = {}
): ClaudeMcpServer => ({
  name,
  status,
  scope: 'user',
  editable: true,
  tools: [{ name: 'read', description: 'Reads', readOnly: true, destructive: false }],
  config: { transport: 'stdio', command: 'npx', args: ['git-mcp'], envKeys: ['TOKEN'] },
  ...over
})

function fakeHost(over: Partial<McpHost> = {}): McpHost {
  return {
    status: vi.fn(() => Promise.resolve([server('git'), server('docs', 'failed', { scope: 'project' })])),
    toggle: vi.fn(() => Promise.resolve([server('git', 'disabled')])),
    reconnect: vi.fn(() => Promise.resolve([server('git')])),
    authenticate: vi.fn(() => Promise.resolve({ authUrl: 'https://auth.example/x', awaitingCallback: true })),
    submitCallback: vi.fn(() => Promise.resolve([server('git')])),
    clearAuth: vi.fn(() => Promise.resolve([server('git')])),
    add: vi.fn(() => Promise.resolve({ servers: [server('git'), server('new')] })),
    remove: vi.fn(() => Promise.resolve([])),
    ...over
  }
}

const byTestId = (id: string): HTMLElement => {
  const found = document.querySelector<HTMLElement>(`[data-testid="${id}"]`)
  if (!found) throw new Error(`no element ${id}`)
  return found
}

function mountManager(host: McpHost, onClose = vi.fn()): void {
  mountWithHosts(<McpManager host={host} active onClose={onClose} />)
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  unmountAll()
  vi.useRealTimers()
})

const flush = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(0)
  await settle()
}

describe('McpManager', () => {
  it('lists the servers by origin with their state', async () => {
    mountManager(fakeHost())
    expect(document.querySelector('[data-testid="mcp-loading"]')).not.toBeNull()
    await flush()
    expect([...document.querySelectorAll('[data-mcp-group]')].map((g) => g.getAttribute('data-mcp-group'))).toEqual([
      'project',
      'user'
    ])
    expect(byTestId('mcp-status-git').textContent).toBe('Conectado')
    expect(byTestId('mcp-status-docs').textContent).toBe('Falhou')
  })

  it('toggles a server through the host and shows the list it answers', async () => {
    const host = fakeHost()
    mountManager(host)
    await flush()
    click(byTestId('mcp-toggle-git'))
    await flush()
    expect(host.toggle).toHaveBeenCalledWith('git', false)
    expect(byTestId('mcp-status-git').textContent).toBe('Desativado')
  })

  it('reconnects a failed server', async () => {
    const host = fakeHost()
    mountManager(host)
    await flush()
    click(byTestId('mcp-reconnect-docs'))
    await flush()
    expect(host.reconnect).toHaveBeenCalledWith('docs')
  })

  it('expands a server to show its configuration and tools', async () => {
    mountManager(fakeHost())
    await flush()
    click(byTestId('mcp-expand-git'))
    const detail = byTestId('mcp-detail-git')
    expect(detail.textContent).toContain('npx git-mcp')
    expect(detail.textContent).toContain('TOKEN')
    expect(detail.querySelector('[data-mcp-tool="read"]')).not.toBeNull()
  })

  it('removes a server only after a confirmation', async () => {
    const host = fakeHost()
    mountManager(host)
    await flush()
    click(byTestId('mcp-remove-git'))
    expect(host.remove).not.toHaveBeenCalled()
    click(byTestId('mcp-remove-confirm-git'))
    await flush()
    expect(host.remove).toHaveBeenCalledWith('git', 'user')
  })

  describe('sign-in', () => {
    const needsAuth = (): McpHost => fakeHost({ status: vi.fn(() => Promise.resolve([server('git', 'needs-auth')])) })

    it('shows the page to open and the callback field, and hands the pasted URL back', async () => {
      const host = needsAuth()
      mountManager(host)
      await flush()
      click(byTestId('mcp-authenticate-git'))
      await flush()
      expect(host.authenticate).toHaveBeenCalledWith('git')
      expect(byTestId('mcp-auth-url-git')).toHaveProperty('value', 'https://auth.example/x')
      typeInto(byTestId('mcp-callback-input-git') as HTMLInputElement, ' http://localhost/cb?code=1 ')
      click(byTestId('mcp-callback-submit-git'))
      await flush()
      expect(host.submitCallback).toHaveBeenCalledWith('git', 'http://localhost/cb?code=1')
    })

    it('offers "open page" only when the host opens pages on this device', async () => {
      mountManager(needsAuth())
      await flush()
      click(byTestId('mcp-authenticate-git'))
      await flush()
      expect(document.querySelector('[data-testid="mcp-auth-open-git"]')).toBeNull()
      unmountAll()

      const openUrl = vi.fn()
      mountManager({ ...needsAuth(), openUrl })
      await flush()
      click(byTestId('mcp-authenticate-git'))
      await flush()
      click(byTestId('mcp-auth-open-git'))
      expect(openUrl).toHaveBeenCalledExactlyOnceWith('https://auth.example/x')
    })

    it('cancels the sign-in', async () => {
      mountManager(needsAuth())
      await flush()
      click(byTestId('mcp-authenticate-git'))
      await flush()
      click(byTestId('mcp-auth-cancel-git'))
      expect(document.querySelector('[data-testid="mcp-auth-git"]')).toBeNull()
    })
  })

  describe('add server', () => {
    it('validates the form, then adds through the host and returns to the list', async () => {
      const host = fakeHost()
      mountManager(host)
      await flush()
      click(byTestId('mcp-add'))
      click(byTestId('mcp-form-submit'))
      expect(host.add).not.toHaveBeenCalled()
      expect(document.querySelectorAll('.mcp-error').length).toBeGreaterThan(0)
      typeInto(byTestId('mcp-form-name') as HTMLInputElement, 'new')
      typeInto(byTestId('mcp-form-command') as HTMLInputElement, 'npx new-mcp --flag')
      click(byTestId('mcp-form-submit'))
      await flush()
      expect(host.add).toHaveBeenCalledTimes(1)
      expect(vi.mocked(host.add).mock.calls[0]?.[0]).toMatchObject({ name: 'new', transport: 'stdio', scope: 'local' })
      expect(document.querySelector('[data-testid="mcp-form"]')).toBeNull()
      expect(document.querySelector('[data-mcp-server="new"]')).not.toBeNull()
    })

    it('shows the error of the computer inline and stays in the form', async () => {
      const host = fakeHost({ add: vi.fn(() => Promise.resolve({ error: 'Name already used' })) })
      mountManager(host)
      await flush()
      click(byTestId('mcp-add'))
      typeInto(byTestId('mcp-form-name') as HTMLInputElement, 'git')
      typeInto(byTestId('mcp-form-command') as HTMLInputElement, 'npx git')
      click(byTestId('mcp-form-submit'))
      await flush()
      expect(byTestId('mcp-form-error').textContent).toBe('Name already used')
    })
  })

  it('says so, and retries, when the first read fails', async () => {
    const status = vi
      .fn<McpHost['status']>()
      .mockResolvedValueOnce(null)
      .mockResolvedValue([server('git')])
    mountManager(fakeHost({ status }))
    await flush()
    expect(byTestId('mcp-load-failed')).not.toBeNull()
    click(byTestId('mcp-retry'))
    await flush()
    expect(document.querySelector('[data-mcp-server="git"]')).not.toBeNull()
  })

  it('shows an empty state with a hint', async () => {
    mountManager(fakeHost({ status: vi.fn(() => Promise.resolve([])) }))
    await flush()
    expect(byTestId('mcp-empty').textContent).toContain('Nenhum servidor MCP configurado.')
  })
})
