import { describe, expect, it, vi } from 'vitest'
import type { WebContents } from 'electron'
import type { ClaudeEvent, ClaudeStarted } from '@shared/types'

type EventListener = (wc: WebContents, event: ClaudeEvent) => void
type StartedListener = (wc: WebContents, conversation: unknown, started: ClaudeStarted) => void
type SessionListener = (event: { type: string; wc: WebContents; id: string }) => void

const listeners = vi.hoisted(() => ({
  event: null as EventListener | null,
  started: null as StartedListener | null,
  session: null as SessionListener | null
}))

vi.mock('./registry', () => ({
  onConversationEvent: (l: EventListener) => (listeners.event = l),
  onConversationStarted: (l: StartedListener) => (listeners.started = l),
  onClaudeSessionEvent: (l: SessionListener) => (listeners.session = l)
}))

const { conversationView, startClaudeMirror } = await import('./mirror')

const wc = {} as WebContents
const conversation = {
  controlState: { model: 'opus', permissionMode: 'plan' as const, effort: null },
  currentSessionId: 's1'
}
const message = (uuid: string): ClaudeEvent => ({
  type: 'message',
  id: 'c1',
  message: { uuid, role: 'assistant', parentToolUseId: null, blocks: [{ type: 'text', text: uuid }] }
})

describe('claude mirror', () => {
  it('applies events emitted while starting, then follows the conversation until it is removed', () => {
    startClaudeMirror()
    startClaudeMirror()
    listeners.event?.(wc, { type: 'status', id: 'c1', status: 'starting' })
    listeners.event?.(wc, message('m1'))
    expect(conversationView(wc, 'c1')).toBeUndefined()

    listeners.started?.(wc, conversation, { id: 'c1', messages: [], favorite: true })
    const started = conversationView(wc, 'c1')
    expect(started).toMatchObject({ model: 'opus', permissionMode: 'plan', sessionId: 's1', favorite: true })
    expect(started?.messages.map((m) => m.uuid)).toEqual(['m1'])

    listeners.event?.(wc, { type: 'delta', id: 'c1', index: 0, kind: 'text', text: 'partial' })
    expect(conversationView(wc, 'c1')?.streaming).toEqual([])
    listeners.event?.(wc, message('m2'))
    expect(conversationView(wc, 'c1')?.messages).toHaveLength(2)

    listeners.session?.({ type: 'change', wc, id: 'c1' })
    expect(conversationView(wc, 'c1')).toBeDefined()
    listeners.session?.({ type: 'removed', wc, id: 'c1' })
    expect(conversationView(wc, 'c1')).toBeUndefined()
    // The last events of a closing conversation are not kept waiting for a start that never comes.
    listeners.event?.(wc, { type: 'status', id: 'c1', status: 'closed' })
    listeners.started?.(wc, conversation, { id: 'c1', messages: [], favorite: false })
    expect(conversationView(wc, 'c1')?.status).toBe('starting')
  })
})
