import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ClaudeConversation } from '@shared/claude/conversation'
import { click, mount, settle, unmountAll } from '@ui/test/dom'
import { ConversationPage } from './ConversationPage'
import { UiHostProvider } from './UiHostProvider'
import { putEntry } from '../conversationState'
import { RpcError } from '../remote/socket'
import { conversationKey, get, set } from '../store'
import {
  connected,
  conversation,
  desktop,
  installFakeLink,
  message,
  resetStore,
  stubMatchMedia,
  workspace
} from '../test/helpers'

const KEY = conversationKey('d1', 'w1', 'c1')
const ROUTE = { name: 'conversation', desktopId: 'd1', workspaceId: 'w1', conversationId: 'c1' } as const

function render(): HTMLElement {
  return mount(
    <UiHostProvider>
      <ConversationPage desktopId="d1" workspaceId="w1" conversationId="c1" />
    </UiHostProvider>
  )
}

function showConversation(extra: Partial<ClaudeConversation> = {}): void {
  putEntry(KEY, {
    status: 'ready',
    conversation: conversation('c1', extra, ['a']),
    hasMore: false,
    loadingMore: false,
    stale: false,
    failure: null
  })
}

beforeEach(() => {
  resetStore()
  stubMatchMedia()
  connected(desktop('d1'))
  set({ route: ROUTE })
})
afterEach(() => {
  unmountAll()
  resetStore()
})

describe('ConversationPage', () => {
  it('tells the person the session may be out of date while a failed read is retried', async () => {
    installFakeLink({
      snapshot: () => {
        throw new RpcError({ code: 'timeout', message: '' })
      }
    })
    showConversation()
    const host = render()
    expect(host.querySelector('[data-testid="conversation-stale"]')).toBeNull()
    await settle()
    expect(host.querySelector('[data-testid="conversation-stale"]')?.textContent).toContain(
      'Não foi possível atualizar'
    )
    expect(host.querySelector('.claude-timeline')).not.toBeNull()
  })

  it('leaves for the workspace when the shown session is no longer on the desktop', async () => {
    installFakeLink({
      snapshot: () => {
        throw new RpcError({ code: 'conversationGone', message: '' })
      }
    })
    showConversation()
    render()
    await settle()
    expect(get().route).toEqual({ name: 'workspace', desktopId: 'd1', workspaceId: 'w1' })
    expect(get().toasts).toMatchObject([{ tone: 'error', text: 'Esta sessão não está mais aberta no computador.' }])
  })
})

describe('ConversationPage: the session menu', () => {
  const menuLabels = (): string[] =>
    [...document.querySelectorAll('[role="menuitem"]')].map((el) => el.textContent.replace(/\s+/g, ' ').trim())
  const openMenu = (): void => click(document.querySelector('button[aria-label="Ações da sessão"]')!)
  const item = (id: string): HTMLElement =>
    document.querySelector<HTMLElement>(`[role="menuitem"][data-action="${id}"]`)!

  beforeEach(() => {
    set({ workspaces: { d1: { status: 'ready', list: [workspace('w1')] } } })
  })

  it('has every action of the desktop panel menu, in its order', async () => {
    installFakeLink()
    showConversation({
      costUsd: 1.5,
      context: { percentage: 41, usedTokens: 1, maxTokens: 2 }
    })
    render()
    await settle()
    openMenu()
    expect(menuLabels()).toEqual([
      'Renomear',
      'Favoritar',
      'Duplicar',
      'Exportar conversa (.md)',
      'Compactar contexto41%',
      'Custo da sessão: $1,50',
      'Uso do plano',
      'Entrar na conta',
      'Servidores MCP',
      'Conversas anteriores',
      'Nova sessão',
      'Fechar sessão'
    ])
  })

  it('shows the account and offers to sign out, asking first', async () => {
    installFakeLink()
    showConversation({ account: { email: 'me@corp.com', subscriptionType: 'max' } })
    render()
    await settle()
    openMenu()
    expect(menuLabels()).toContain('Conta: me@corp.com · Max')
    expect(menuLabels()).not.toContain('Entrar na conta')
    click(item('logout'))
    expect(get().logoutAsk).toEqual({ desktopId: 'd1', workspaceId: 'w1' })
  })

  it('opens the sign-in, the MCP servers and the usage report', async () => {
    const link = installFakeLink({ usage: () => null })
    showConversation()
    render()
    await settle()
    openMenu()
    click(item('login'))
    expect(get().login).toMatchObject({ phase: 'choose' })
    openMenu()
    click(item('mcp'))
    expect(get().mcp).toEqual({ scope: { desktopId: 'd1', workspaceId: 'w1' }, conversationId: 'c1' })
    openMenu()
    click(item('usage'))
    await settle()
    expect(link.argsOf('usage')).toEqual([['w1', 'c1']])
  })

  it('duplicates and compacts the session, and has nothing to duplicate in an empty one', async () => {
    const link = installFakeLink({
      fork: () => 'forked',
      open: () => ({ conversationId: 'c2', sessionId: 'forked' }),
      send: () => 'u1'
    })
    showConversation()
    render()
    await settle()
    openMenu()
    click(item('duplicate'))
    await settle()
    expect(link.argsOf('fork')).toEqual([['w1', 'c1']])
    expect(get().route).toMatchObject({ conversationId: 'c2' })
    set({ route: ROUTE })
    openMenu()
    click(item('compact'))
    await settle()
    expect(link.argsOf('send')).toEqual([['w1', 'c1', { text: '/compact', images: [] }]])
    unmountAll()
    resetStore()
    connected(desktop('d1'))
    set({ route: ROUTE })
    putEntry(KEY, {
      status: 'ready',
      conversation: conversation('c1'),
      hasMore: false,
      loadingMore: false,
      stale: false,
      failure: null
    })
    render()
    await settle()
    openMenu()
    expect(item('duplicate').getAttribute('aria-disabled') ?? item('duplicate').hasAttribute('disabled')).toBeTruthy()
  })

  it('warns on the menu button when the context is nearly full', async () => {
    installFakeLink()
    showConversation({ context: { percentage: 96, usedTokens: 1, maxTokens: 2 } })
    render()
    await settle()
    const button = document.querySelector('button[aria-label^="Mais ações da sessão"]')
    expect(button?.getAttribute('aria-label')).toContain('contexto em 96%')
    expect(button?.className).toContain('context-full')
  })
})

describe('ConversationPage: previous sessions', () => {
  const sessions = [
    { sessionId: 'old1', title: 'Refactor billing', lastModified: Date.now() - 1000, favorite: false },
    { sessionId: 's-c1', title: 'This one', lastModified: Date.now() - 2000, favorite: false }
  ]
  const openHistory = (): void => {
    click(document.querySelector('button[aria-label="Ações da sessão"]')!)
    click(document.querySelector('[role="menuitem"][data-action="history"]')!)
  }

  beforeEach(() => {
    set({
      workspaces: {
        d1: {
          status: 'ready',
          list: [
            workspace('w1', {
              conversations: [
                {
                  id: 'c1',
                  sessionId: 's-c1',
                  title: 'This one',
                  status: 'idle',
                  agentStatus: 'idle',
                  unread: 0,
                  pending: 0,
                  favorite: false
                }
              ]
            })
          ]
        }
      }
    })
  })

  it('searches the sessions of the workspace and resumes one', async () => {
    const link = installFakeLink({
      sessions: () => sessions,
      open: () => ({ conversationId: 'c9', sessionId: 'old1' })
    })
    showConversation()
    render()
    await settle()
    openHistory()
    await settle()
    expect(document.querySelectorAll('.claude-history-item')).toHaveLength(2)
    click(document.querySelector('[data-session-id="old1"]')!)
    await settle()
    expect(link.argsOf('open')).toEqual([['w1', { resume: 'old1' }]])
    expect(get().route).toMatchObject({ conversationId: 'c9' })
    expect(document.querySelector('.claude-history')).toBeNull()
  })

  it('goes to a session that is already open instead of resuming it twice', async () => {
    const link = installFakeLink({ sessions: () => sessions })
    showConversation()
    render()
    await settle()
    openHistory()
    await settle()
    click(document.querySelector('[data-session-id="s-c1"]')!)
    await settle()
    expect(link.argsOf('open')).toHaveLength(0)
    expect(get().route).toMatchObject({ conversationId: 'c1' })
  })
})

describe('ConversationPage: banners and the mode menu', () => {
  it('offers to sign in on an authentication error and to start another session when it ended', async () => {
    const link = installFakeLink({ open: () => ({ conversationId: 'c2', sessionId: null }) })
    showConversation({ error: { code: 'auth', message: 'Not logged in' } })
    render()
    await settle()
    click(document.querySelector('[data-testid="banner-login"]')!)
    expect(get().login).toMatchObject({ phase: 'choose', scope: { desktopId: 'd1', workspaceId: 'w1' } })
    click([...document.querySelectorAll('.claude-banner button')].find((b) => b.textContent === 'Nova conversa')!)
    await settle()
    expect(link.argsOf('open')).toEqual([['w1', {}]])
  })

  it('retries the last message after a failed turn', async () => {
    const link = installFakeLink({ send: () => 'u1' })
    showConversation({
      messages: [{ ...message('hi', 'user'), checkpoint: true }],
      error: { code: 'process', message: 'CLI crashed' }
    })
    render()
    await settle()
    click(document.querySelector('[data-testid="banner-retry"]')!)
    await settle()
    expect(link.argsOf('send')).toEqual([['w1', 'c1', { text: 'hi', images: [] }]])
  })

  const bypassOption = (): HTMLElement =>
    document.querySelector<HTMLElement>('[data-testid="claude-mode-chip-menu"] [data-mode="bypassPermissions"]')!

  it.each([
    [false, true],
    [true, false]
  ])('allowBypassPermissions=%s: the bypass option is locked=%s', async (allow, locked) => {
    installFakeLink({ setPermissionMode: () => undefined })
    set({ workspaces: { d1: { status: 'ready', list: [workspace('w1', { allowBypassPermissions: allow })] } } })
    showConversation()
    render()
    await settle()
    click(document.querySelector('[data-testid="claude-mode-chip"]')!)
    const option = bypassOption()
    expect(option.hasAttribute('disabled') || option.getAttribute('aria-disabled') === 'true').toBe(locked)
  })

  it('sets bypass mode through the desktop when the computer allows it', async () => {
    const link = installFakeLink({ setPermissionMode: () => undefined })
    set({ workspaces: { d1: { status: 'ready', list: [workspace('w1', { allowBypassPermissions: true })] } } })
    showConversation()
    render()
    await settle()
    click(document.querySelector('[data-testid="claude-mode-chip"]')!)
    click(bypassOption())
    await settle()
    expect(link.argsOf('setPermissionMode')).toEqual([['w1', 'c1', 'bypassPermissions']])
  })
})
