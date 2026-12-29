import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook } from '@ui/test/renderHook'
import { unmountAll } from '@ui/test/dom'
import { act } from 'react'
import type { ClaudeConversation } from '@shared/claude/conversation'
import { putEntry, updateConversation } from './conversationState'
import { webClaudeHost, webUiHost } from './hosts'
import { conversationKey, get, set } from './store'
import { conversation, installFakeLink, resetStore, settle } from './test/helpers'

const scope = { desktopId: 'd1', workspaceId: 'w1' }
const NO_WORKSPACE = { root: null, allowBypassPermissions: false }
const KEY = conversationKey('d1', 'w1', 'c1')

function load(extra: Partial<ClaudeConversation> = {}): void {
  putEntry(KEY, {
    status: 'ready',
    conversation: conversation('c1', extra),
    hasMore: false,
    loadingMore: false,
    stale: false,
    failure: null
  })
}

beforeEach(() => {
  resetStore()
  set({ boot: 'ready', link: 'open' })
})
afterEach(() => {
  unmountAll()
  resetStore()
})

describe('webClaudeHost', () => {
  it('has no editor capabilities, but can rewind, focus the prompt and open a page on the device', () => {
    const host = webClaudeHost(scope, { root: '/home/dev/demo', allowBypassPermissions: false })
    expect(host.root).toBe('/home/dev/demo')
    for (const missing of ['openPath', 'reviewChangedFile', 'editReview'] as const)
      expect(host[missing]).toBeUndefined()
    for (const present of ['rewind', 'focusPrompt', 'openUrl'] as const) expect(host[present]).toBeTypeOf('function')
  })

  it('offers bypass mode only when the computer allows it', () => {
    expect(webClaudeHost(scope, { root: null, allowBypassPermissions: false }).allowBypassPermissions).toBe(false)
    expect(webClaudeHost(scope, { root: null, allowBypassPermissions: true }).allowBypassPermissions).toBe(true)
  })

  it('knows the conversations of its own workspace only', () => {
    load()
    const host = webClaudeHost(scope, NO_WORKSPACE)
    expect(host.hasConversation('c1')).toBe(true)
    expect(host.hasConversation('c2')).toBe(false)
    expect(webClaudeHost({ desktopId: 'd1', workspaceId: 'other' }, NO_WORKSPACE).hasConversation('c1')).toBe(false)
  })

  it('shows a card only for the conversation on screen while the tab is in the foreground', () => {
    const host = webClaudeHost(scope, NO_WORKSPACE)
    set({ route: { name: 'conversation', desktopId: 'd1', workspaceId: 'w1', conversationId: 'c1' }, visible: true })
    expect(host.isCardVisible('c1')).toBe(true)
    expect(host.isCardVisible('c2')).toBe(false)
    set({ visible: false })
    expect(host.isCardVisible('c1')).toBe(false)
    set({ route: { name: 'home' }, visible: true })
    expect(host.isCardVisible('c1')).toBe(false)
  })

  it('sends the mode, model and effort changes to the desktop of its scope', async () => {
    const link = installFakeLink()
    load({ models: [{ value: 'sonnet', displayName: 'Sonnet', description: '', efforts: [] }], effort: 'high' })
    const host = webClaudeHost(scope, NO_WORKSPACE)
    host.setMode('c1', 'acceptEdits')
    host.setModel('c1', 'sonnet')
    await settle()
    host.setEffort('c1', 'low')
    await settle()
    // Sonnet takes no effort: the model change already reset it, then the slider sets one explicitly.
    expect(link.calls.map((c) => `${c.method} ${JSON.stringify(c.args.slice(2))}`)).toEqual([
      'setPermissionMode ["acceptEdits"]',
      'setModel ["sonnet"]',
      'setEffort [null]',
      'setEffort ["low"]'
    ])
  })

  it('answers requests through the desktop', async () => {
    const link = installFakeLink({ respond: () => true, stopTask: () => undefined })
    load()
    const host = webClaudeHost(scope, NO_WORKSPACE)
    expect(await host.stopTask('c1', 't1')).toBe(true)
    expect(link.argsOf('stopTask')).toEqual([['w1', 'c1', 't1']])
    expect(await host.respond('c1', 'missing', { behavior: 'allow' })).toBe(false)
  })

  it('selects one field of a conversation and renders again only when it changes', () => {
    load()
    const host = webClaudeHost(scope, NO_WORKSPACE)
    let renders = 0
    const hook = renderHook<string | null, string>((id) => {
      renders++
      return host.useConversationField(id, (c) => c.title, 'fallback')
    }, 'c1')
    expect(hook.current).toBe('Title')
    const before = renders
    act(() => updateConversation(KEY, (c) => ({ ...c, costUsd: 3 })))
    expect(renders).toBe(before)
    act(() => updateConversation(KEY, (c) => ({ ...c, title: 'Renamed' })))
    expect(hook.current).toBe('Renamed')
    hook.rerender('unknown')
    expect(hook.current).toBe('fallback')
    hook.rerender(null)
    expect(hook.current).toBe('fallback')
  })
})

describe('webUiHost', () => {
  it('copies to the clipboard, and tells the person when it cannot', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>()
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    const host = webUiHost('pt-BR', 'dark')
    writeText.mockResolvedValue()
    expect(await host.copyText('abc')).toBe(true)
    expect(writeText).toHaveBeenCalledWith('abc')
    expect(get().toasts).toEqual([])
    writeText.mockRejectedValue(new Error('denied'))
    expect(await host.copyText('abc')).toBe(false)
    expect(get().toasts).toMatchObject([
      { tone: 'error', text: 'Não foi possível copiar para a área de transferência.' }
    ])
    vi.unstubAllGlobals()
  })

  it('carries the language and theme, and opens only web links', () => {
    const host = webUiHost('es', 'light')
    expect(host).toMatchObject({ locale: 'es', themeKind: 'light' })
    const opened: string[] = []
    const original = window.open
    window.open = ((url: string) => void opened.push(url)) as unknown as typeof window.open
    host.openExternal('https://example.com/x')
    host.openExternal('javascript:alert(1)')
    window.open = original
    expect(opened).toEqual(['https://example.com/x'])
  })
})
