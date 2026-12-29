import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ClaudeConversation } from '@shared/claude/conversation'
import { compactSession, retryLastPrompt, sendPrompt } from './promptActions'
import { putEntry } from './conversationState'
import { RpcError } from './remote/socket'
import { conversationKey, get, set } from './store'
import { conversation, installFakeLink, message, resetStore, settle } from './test/helpers'

const scope = { desktopId: 'd1', workspaceId: 'w1' }
const KEY = conversationKey('d1', 'w1', 'c1')
const current = (): ClaudeConversation => {
  const found = get().conversations[KEY]?.conversation
  if (!found) throw new Error('no conversation')
  return found
}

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
afterEach(resetStore)

describe('sendPrompt', () => {
  it('queues the message, binds the uuid the desktop answers and sends only text and images', async () => {
    const link = installFakeLink({ send: () => 'uuid-1' })
    load()
    const image = { mediaType: 'image/png' as const, data: 'AAAA' }
    const sending = sendPrompt(scope, 'c1', '  hello  ', [image])
    expect(current().queued).toMatchObject([{ text: 'hello', imageCount: 1, uuid: null }])
    expect(await sending).toBe(true)
    expect(link.argsOf('send')).toEqual([['w1', 'c1', { text: 'hello', images: [image] }]])
    expect(current().queued[0]?.uuid).toBe('uuid-1')
  })

  it('sends the workspace attachments and asks for the computer editor context when told to', async () => {
    const link = installFakeLink({ send: () => 'u' })
    load()
    const attachments = [{ path: 'src/a.ts', startLine: 1, endLine: 3 }, { path: 'docs' }]
    expect(await sendPrompt(scope, 'c1', 'see these', [], { attachments, autoContext: true })).toBe(true)
    expect(link.argsOf('send')).toEqual([
      ['w1', 'c1', { text: 'see these', images: [], attachments, autoContext: true }]
    ])
  })

  it('sends a message made only of attachments, and never takes it for a local command', async () => {
    const link = installFakeLink({ send: () => 'u' })
    load()
    expect(await sendPrompt(scope, 'c1', '/clear', [], { attachments: [{ path: 'a.ts' }] })).toBe(true)
    expect(await sendPrompt(scope, 'c1', '', [], { attachments: [{ path: 'a.ts' }] })).toBe(true)
    expect(link.argsOf('send')).toHaveLength(2)
    expect(link.argsOf('open')).toHaveLength(0)
  })

  it('takes the message out of the queue and keeps the text when the desktop refuses', async () => {
    installFakeLink({
      send: () => {
        throw new RpcError({ code: 'user', message: 'Session closed' })
      }
    })
    load()
    expect(await sendPrompt(scope, 'c1', 'hello', [])).toBe(false)
    expect(current().queued).toEqual([])
    expect(get().toasts.map((t) => t.text)).toEqual(['Session closed'])
  })

  it('does not send an empty prompt or one to a closed session', async () => {
    const link = installFakeLink({ send: () => 'u' })
    load({ status: 'closed' })
    expect(await sendPrompt(scope, 'c1', '   ', [])).toBe(false)
    expect(await sendPrompt(scope, 'c1', 'hello', [])).toBe(false)
    expect(link.argsOf('send')).toHaveLength(0)
    expect(get().toasts).toHaveLength(1)
  })

  it('sends a command with arguments to the CLI', async () => {
    const link = installFakeLink({ send: () => 'u' })
    load()
    await sendPrompt(scope, 'c1', '/clear now', [])
    expect(link.argsOf('send')).toHaveLength(1)
  })
})

describe('local commands', () => {
  it('/clear opens a session like this one in its place and closes this one', async () => {
    const link = installFakeLink({ open: () => ({ conversationId: 'c2', sessionId: null }) })
    set({ route: { name: 'conversation', desktopId: 'd1', workspaceId: 'w1', conversationId: 'c1' } })
    load({ model: 'sonnet', permissionMode: 'bypassPermissions', effort: 'high' })
    expect(await sendPrompt(scope, 'c1', '/clear', [])).toBe(true)
    expect(link.argsOf('send')).toHaveLength(0)
    expect(link.argsOf('open')).toEqual([
      ['w1', { model: 'sonnet', permissionMode: 'bypassPermissions', effort: 'high' }]
    ])
    expect(link.argsOf('close')).toEqual([['w1', 'c1']])
    expect(get().route).toEqual({ name: 'conversation', desktopId: 'd1', workspaceId: 'w1', conversationId: 'c2' })
    expect(get().toasts).toEqual([])
  })

  it('/usage shows the usage report', async () => {
    const link = installFakeLink({ usage: () => null })
    load()
    expect(await sendPrompt(scope, 'c1', '/usage', [])).toBe(true)
    await settle()
    expect(link.argsOf('usage')).toEqual([['w1', 'c1']])
    expect(get().usage).toEqual({ key: KEY, status: 'ready', report: null })
  })

  it('/mcp opens the MCP manager of the conversation', async () => {
    const link = installFakeLink()
    load()
    expect(await sendPrompt(scope, 'c1', '/mcp', [])).toBe(true)
    expect(get().mcp).toEqual({ scope, conversationId: 'c1' })
    expect(link.argsOf('send')).toHaveLength(0)
  })

  it('/login opens the sign-in sheet and /logout asks first', async () => {
    const link = installFakeLink()
    load()
    expect(await sendPrompt(scope, 'c1', '/login', [])).toBe(true)
    expect(get().login).toMatchObject({ scope, phase: 'choose' })
    expect(await sendPrompt(scope, 'c1', ' /logout ', [])).toBe(true)
    expect(get().logoutAsk).toEqual(scope)
    expect(link.calls).toEqual([])
  })
})

describe('compactSession and retryLastPrompt', () => {
  it('/compact goes to the CLI like any message', async () => {
    const link = installFakeLink({ send: () => 'u' })
    load()
    compactSession(scope, 'c1')
    await settle()
    expect(link.argsOf('send')).toEqual([['w1', 'c1', { text: '/compact', images: [] }]])
  })

  it('repeats the last message the person sent and clears the error', async () => {
    const link = installFakeLink({ send: () => 'u' })
    const user = { ...message('u1', 'user'), checkpoint: true }
    load({ messages: [user], error: { code: 'other', message: 'boom' } })
    retryLastPrompt(scope, 'c1')
    expect(current().error).toBeNull()
    await settle()
    expect(link.argsOf('send')).toEqual([['w1', 'c1', { text: 'u1', images: [] }]])
  })

  it('says so when there is nothing to repeat', () => {
    const link = installFakeLink()
    load()
    retryLastPrompt(scope, 'c1')
    expect(link.argsOf('send')).toHaveLength(0)
    expect(get().toasts[0]?.text).toContain('anterior')
  })
})
