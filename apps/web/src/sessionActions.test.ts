import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaudeConversation } from '@shared/claude/conversation'
import { putEntry } from './conversationState'
import { getDraft, saveDraft } from './drafts'
import { registerPrompt } from './promptBridge'
import { RpcError } from './remote/socket'
import { clearSession, duplicateSession, exportSession, lastUserText, rewindSession } from './sessionActions'
import { conversationKey, get, set } from './store'
import { conversation, installFakeLink, message, resetStore, settle } from './test/helpers'

const scope = { desktopId: 'd1', workspaceId: 'w1' }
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

const unmounts: Array<() => void> = []

/** A prompt on screen for the conversation; it leaves when the test ends. */
function mountPrompt(): ReturnType<typeof vi.fn> {
  const setText = vi.fn()
  unmounts.push(registerPrompt(KEY, { focus: vi.fn(), setText }))
  return setText
}

beforeEach(() => {
  resetStore()
  set({ boot: 'ready', link: 'open' })
})
afterEach(() => {
  for (const off of unmounts.splice(0)) off()
  vi.useRealTimers()
  resetStore()
})

describe('clearSession', () => {
  it('opens a session with the same model, mode and effort, shows it in place of this one and closes this one', async () => {
    const link = installFakeLink({ open: () => ({ conversationId: 'c2', sessionId: null }) })
    set({ route: { name: 'conversation', desktopId: 'd1', workspaceId: 'w1', conversationId: 'c1' } })
    load({ model: 'sonnet', permissionMode: 'bypassPermissions', effort: 'low' })
    const pushed = vi.spyOn(history, 'pushState')
    expect(await clearSession(scope, 'c1')).toBe(true)
    expect(link.log).toEqual(['rpc open', 'rpc close'])
    expect(link.argsOf('open')).toEqual([
      ['w1', { model: 'sonnet', permissionMode: 'bypassPermissions', effort: 'low' }]
    ])
    expect(get().route).toMatchObject({ name: 'conversation', conversationId: 'c2' })
    // Replaced, not pushed: "back" does not return to the session that was cleared.
    expect(pushed).not.toHaveBeenCalled()
  })

  it('does not pull the person back when they left while the new session was opening, but still closes the old one', async () => {
    let release: (value: { conversationId: string; sessionId: null }) => void = () => undefined
    const link = installFakeLink({ open: () => new Promise((resolve) => (release = resolve)) })
    set({ route: { name: 'conversation', desktopId: 'd1', workspaceId: 'w1', conversationId: 'c1' } })
    load()
    const clearing = clearSession(scope, 'c1')
    await settle()
    set({ route: { name: 'home' } })
    release({ conversationId: 'c2', sessionId: null })
    expect(await clearing).toBe(true)
    expect(get().route).toEqual({ name: 'home' })
    expect(link.argsOf('close')).toEqual([['w1', 'c1']])
  })

  it('does nothing while Claude is working', async () => {
    const link = installFakeLink()
    load({ status: 'working' })
    expect(await clearSession(scope, 'c1')).toBe(false)
    expect(link.calls).toEqual([])
    expect(get().toasts[0]?.text).toContain('Aguarde')
  })

  it('keeps the session when the new one cannot be opened', async () => {
    const link = installFakeLink({
      open: () => {
        throw new RpcError({ code: 'user', message: 'No room' })
      }
    })
    load()
    expect(await clearSession(scope, 'c1')).toBe(false)
    expect(link.argsOf('close')).toHaveLength(0)
    expect(get().toasts[0]).toMatchObject({ tone: 'error', text: expect.stringContaining('No room') })
  })

  it('still counts as cleared when the old session refuses to close, without bothering the person', async () => {
    installFakeLink({
      open: () => ({ conversationId: 'c2', sessionId: null }),
      close: () => {
        throw new RpcError({ code: 'user', message: 'busy' })
      }
    })
    load()
    expect(await clearSession(scope, 'c1')).toBe(true)
    expect(get().toasts).toEqual([])
  })
})

describe('duplicateSession', () => {
  it('forks the session, opens the copy with the same mode and effort and shows it', async () => {
    const link = installFakeLink({
      fork: () => 'forked',
      open: () => ({ conversationId: 'c5', sessionId: 'forked' })
    })
    load({ permissionMode: 'plan', effort: 'high' })
    await duplicateSession(scope, 'c1')
    expect(link.argsOf('fork')).toEqual([['w1', 'c1']])
    expect(link.argsOf('open')).toEqual([['w1', { resume: 'forked', permissionMode: 'plan', effort: 'high' }]])
    expect(get().route).toMatchObject({ name: 'conversation', conversationId: 'c5' })
  })

  it('stays where the person went while the copy was opening', async () => {
    let release: (value: { conversationId: string; sessionId: string }) => void = () => undefined
    installFakeLink({ fork: () => 'forked', open: () => new Promise((resolve) => (release = resolve)) })
    set({ route: { name: 'conversation', desktopId: 'd1', workspaceId: 'w1', conversationId: 'c1' } })
    load()
    const duplicating = duplicateSession(scope, 'c1')
    await settle()
    set({ route: { name: 'settings' } })
    release({ conversationId: 'c5', sessionId: 'forked' })
    await duplicating
    expect(get().route).toEqual({ name: 'settings' })
  })

  it('tells the person when the fork fails and does not open anything', async () => {
    const link = installFakeLink({
      fork: () => {
        throw new RpcError({ code: 'user', message: 'Nothing to copy' })
      }
    })
    load()
    await duplicateSession(scope, 'c1')
    expect(link.argsOf('open')).toHaveLength(0)
    expect(get().toasts[0]?.text).toBe('Nothing to copy')
  })
})

describe('exportSession', () => {
  it('downloads the Markdown the desktop rendered, under a name the device accepts', async () => {
    installFakeLink({ exportMarkdown: () => ({ fileName: 'a/b:chat.md', markdown: '# Chat' }) })
    load()
    const clicks: Array<{ download: string; href: string }> = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicks.push({ download: this.download, href: this.href })
    })
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:chat')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
    await exportSession(scope, 'c1')
    expect(clicks).toEqual([{ download: 'a_b_chat.md', href: 'blob:chat' }])
    expect(await (create.mock.calls[0]?.[0] as Blob).text()).toBe('# Chat')
    expect(get().toasts[0]?.text).toBe('Conversa exportada')
  })

  it('shows the failure and downloads nothing', async () => {
    installFakeLink({
      exportMarkdown: () => {
        throw new RpcError({ code: 'tooLarge', message: 'Too big' })
      }
    })
    load()
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    await exportSession(scope, 'c1')
    expect(click).not.toHaveBeenCalled()
    expect(get().toasts[0]).toMatchObject({ tone: 'error', text: 'Too big' })
  })
})

describe('rewindSession', () => {
  it('rewinds, hands the message back to the empty box and tells how many files came back', async () => {
    const link = installFakeLink({ rewind: () => ({ filesChanged: ['a.ts', 'b.ts'] }) })
    load()
    const setText = mountPrompt()
    await rewindSession(scope, 'c1', 'm1', { code: true, conversation: true }, 'fix the bug')
    expect(link.argsOf('rewind')).toEqual([['w1', 'c1', 'm1', { code: true, conversation: true }]])
    expect(setText).toHaveBeenCalledWith('fix the bug')
    expect(get().toasts[0]?.text).toBe('2 arquivo(s) restaurado(s).')
  })

  it('keeps a draft in the box and puts the message at its end', async () => {
    installFakeLink({ rewind: () => ({ filesChanged: [] }) })
    load()
    saveDraft(KEY, 'half typed')
    const setText = mountPrompt()
    await rewindSession(scope, 'c1', 'm1', { code: false, conversation: true }, 'old message')
    expect(setText).toHaveBeenCalledWith('half typed\n\nold message')
    expect(get().toasts[0]?.text).toContain('rascunho')
  })

  it('writes the draft itself when the prompt is not on screen', async () => {
    installFakeLink({ rewind: () => ({ filesChanged: [] }) })
    load()
    await rewindSession(scope, 'c1', 'm1', { code: false, conversation: true }, 'old message')
    expect(getDraft(KEY)).toBe('old message')
  })

  it('leaves the box alone when only the code goes back', async () => {
    installFakeLink({ rewind: () => ({ filesChanged: ['a.ts'] }) })
    load()
    const setText = mountPrompt()
    await rewindSession(scope, 'c1', 'm1', { code: true, conversation: false }, 'old message')
    expect(setText).not.toHaveBeenCalled()
  })

  it('waits for the turn to end and ignores a second rewind in flight', async () => {
    const link = installFakeLink({ rewind: () => ({ filesChanged: [] }) })
    load({ status: 'working' })
    await rewindSession(scope, 'c1', 'm1', { code: true, conversation: true }, 'x')
    expect(link.calls).toEqual([])
    load()
    const first = rewindSession(scope, 'c1', 'm1', { code: true, conversation: false }, 'x')
    await rewindSession(scope, 'c1', 'm1', { code: true, conversation: false }, 'x')
    await first
    expect(link.argsOf('rewind')).toHaveLength(1)
  })

  it('keeps the box as it is when the desktop refuses', async () => {
    installFakeLink({
      rewind: () => {
        throw new RpcError({ code: 'user', message: 'No checkpoint' })
      }
    })
    load()
    const setText = mountPrompt()
    await rewindSession(scope, 'c1', 'm1', { code: true, conversation: true }, 'x')
    expect(setText).not.toHaveBeenCalled()
    expect(get().toasts[0]?.text).toBe('No checkpoint')
  })
})

describe('lastUserText', () => {
  it('is the text of the last message the person sent, ignoring tool results and subagents', () => {
    const sent = { ...message('first', 'user'), checkpoint: true }
    const later = { ...message('second', 'user'), checkpoint: true }
    const sub = { ...message('sub', 'user'), checkpoint: true, parentToolUseId: 'tool' }
    load({ messages: [sent, message('a'), later, sub] })
    expect(lastUserText(scope, 'c1')).toBe('second')
  })

  it('is null when nothing was sent yet', () => {
    load({ messages: [message('a')] })
    expect(lastUserText(scope, 'c1')).toBeNull()
    expect(lastUserText(scope, 'missing')).toBeNull()
  })
})
