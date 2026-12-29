import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaudeMcpServer } from '@shared/types'
import { click, mount, settle, typeInto, unmountAll } from '@ui/test/dom'
import { LoginSheet } from './LoginSheet'
import { LogoutConfirm } from './LogoutConfirm'
import { McpSheet } from './McpSheet'
import { UiHostProvider } from './UiHostProvider'
import { askLogout, openLogin } from '../accountActions'
import { putEntry } from '../conversationState'
import { openMcp } from '../mcpActions'
import { conversationKey, get, set } from '../store'
import { conversation, installFakeLink, resetStore } from '../test/helpers'

const scope = { desktopId: 'd1', workspaceId: 'w1' }
const render = (node: React.ReactElement): HTMLElement => mount(<UiHostProvider>{node}</UiHostProvider>)
const byTestId = (id: string): HTMLElement => {
  const found = document.querySelector<HTMLElement>(`[data-testid="${id}"]`)
  if (!found) throw new Error(`no element ${id}`)
  return found
}

beforeEach(() => {
  resetStore()
  set({ boot: 'ready', link: 'open' })
})
afterEach(() => {
  unmountAll()
  resetStore()
})

describe('LoginSheet', () => {
  it('shows nothing until a sign-in is opened', () => {
    const host = render(<LoginSheet />)
    expect(host.querySelector('[data-testid="login-sheet"]')).toBeNull()
  })

  it('walks from the choice of method to the code, opening the page on this device', async () => {
    const opened: string[] = []
    vi.spyOn(window, 'open').mockImplementation((url) => {
      opened.push(String(url))
      return null
    })
    const link = installFakeLink({
      loginStart: () => ({ loginId: 'l1', url: 'https://claude.ai/oauth/x' }),
      loginSubmitCode: () => undefined,
      authStatus: () => ({ loggedIn: true, email: 'me@corp.com' })
    })
    render(<LoginSheet />)
    openLogin(scope)
    await settle()
    expect(document.querySelector('[data-testid="login-email"]')).toBeNull()
    click(byTestId('login-method-sso'))
    typeInto(byTestId('login-email') as HTMLInputElement, 'me@corp.com')
    click(byTestId('login-method-claudeai'))
    click(byTestId('login-start'))
    await settle()
    expect(link.argsOf('loginStart')).toEqual([['w1', { method: 'claudeai' }]])
    // The button that started it is gone: the code field has the focus.
    expect(document.activeElement).toBe(byTestId('login-code'))
    click(byTestId('login-open'))
    expect(opened).toEqual(['https://claude.ai/oauth/x'])
    expect(byTestId('login-submit').hasAttribute('disabled')).toBe(true)
    typeInto(byTestId('login-code') as HTMLInputElement, 'abc#123')
    click(byTestId('login-submit'))
    await settle()
    expect(link.argsOf('loginSubmitCode')).toEqual([['w1', 'l1', 'abc#123']])
    expect(byTestId('login-done').textContent).toContain('me@corp.com')
    expect(document.activeElement).toBe(byTestId('login-close'))
    click(byTestId('login-close'))
    expect(get().login).toBeNull()
  })

  it('shows what went wrong and lets the person try again', async () => {
    installFakeLink({
      loginStart: () => ({ loginId: 'l1', url: 'https://claude.ai/oauth/x' }),
      loginSubmitCode: () => {
        throw new Error('Invalid code')
      }
    })
    render(<LoginSheet />)
    openLogin(scope)
    await settle()
    click(byTestId('login-start'))
    await settle()
    typeInto(byTestId('login-code') as HTMLInputElement, 'nope')
    click(byTestId('login-submit'))
    await settle()
    expect(byTestId('login-error').textContent).toBe('Invalid code')
    expect(document.querySelector('[data-testid="login-code"]')).not.toBeNull()
    expect(document.activeElement).toBe(byTestId('login-code'))
  })

  it('cancelling closes the sheet and stops the sign-in on the computer', async () => {
    const link = installFakeLink({
      loginStart: () => ({ loginId: 'l1', url: 'https://x.example' }),
      loginCancel: () => undefined
    })
    render(<LoginSheet />)
    openLogin(scope)
    await settle()
    click(byTestId('login-start'))
    await settle()
    click(byTestId('login-cancel'))
    await settle()
    expect(link.argsOf('loginCancel')).toEqual([['w1', 'l1']])
    expect(document.querySelector('[data-testid="login-sheet"]')).toBeNull()
  })
})

describe('LogoutConfirm', () => {
  it('asks, and signs out only when confirmed', async () => {
    const link = installFakeLink({ logout: () => undefined })
    render(<LogoutConfirm />)
    expect(document.querySelector('[data-testid="confirm-modal"]')).toBeNull()
    askLogout(scope)
    await settle()
    expect(document.querySelector('[data-testid="confirm-modal"]')).not.toBeNull()
    click(byTestId('confirm-action'))
    await settle()
    expect(link.argsOf('logout')).toEqual([['w1']])
    expect(get().logoutAsk).toBeNull()
  })

  it('does nothing when dismissed', async () => {
    const link = installFakeLink({ logout: () => undefined })
    render(<LogoutConfirm />)
    askLogout(scope)
    await settle()
    click(document.querySelector('[data-modal-safe]')!)
    await settle()
    expect(link.argsOf('logout')).toHaveLength(0)
    expect(get().logoutAsk).toBeNull()
  })
})

describe('McpSheet', () => {
  const key = conversationKey('d1', 'w1', 'c1')
  const server: ClaudeMcpServer = { name: 'git', status: 'connected', scope: 'user', editable: true, tools: [] }

  function show(): void {
    putEntry(key, {
      status: 'ready',
      conversation: conversation('c1'),
      hasMore: false,
      loadingMore: false,
      stale: false,
      failure: null
    })
  }

  it('lists the servers of the conversation and toggles one over the relay', async () => {
    const link = installFakeLink({
      mcpStatus: () => [server],
      mcpToggle: () => [{ ...server, status: 'disabled' }]
    })
    show()
    render(<McpSheet />)
    openMcp(scope, 'c1')
    await settle()
    expect(byTestId('mcp-status-git').textContent).toBe('Conectado')
    click(byTestId('mcp-toggle-git'))
    await settle()
    expect(link.argsOf('mcpToggle')).toEqual([['w1', 'c1', 'git', false]])
    expect(byTestId('mcp-status-git').textContent).toBe('Desativado')
  })

  it('closes with the conversation', async () => {
    installFakeLink({ mcpStatus: () => [server] })
    show()
    render(<McpSheet />)
    openMcp(scope, 'c1')
    await settle()
    expect(document.querySelector('[data-testid="claude-mcp-modal"]')).not.toBeNull()
    set((s) => {
      const { [key]: _gone, ...rest } = s.conversations
      return { conversations: rest }
    })
    await settle()
    expect(get().mcp).toBeNull()
    expect(document.querySelector('[data-testid="claude-mcp-modal"]')).toBeNull()
  })
})
