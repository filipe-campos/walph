import { describe, expect, it, vi } from 'vitest'
import type { WebContents } from 'electron'

type Listener = (event: Record<string, unknown>) => void
const state: { listener: Listener | null; muted: boolean; root: string | null } = vi.hoisted(() => ({
  listener: null,
  muted: false,
  root: '/repo'
}))

vi.mock('../claude/registry', () => ({ onClaudeSessionEvent: (l: Listener) => (state.listener = l) }))
vi.mock('../window/windows', () => ({ workspaceOf: () => ({ root: state.root, muted: state.muted }) }))
vi.mock('./workspaces', () => ({ remoteWorkspaceId: () => 'w1' }))

const { startRemoteNotifications } = await import('./notifications')

describe('remote notifications', () => {
  it('pushes the moments the OS notification uses, never a silent dismiss', () => {
    const push = vi.fn()
    startRemoteNotifications(push)
    const wc = {} as WebContents
    const change = { type: 'change', wc, id: 'c1', status: 'attention', previous: 'running', unread: 1 }
    state.listener?.({ ...change, notify: 'attention', question: true, sessionTitle: 'Fix the bug' })
    expect(push).toHaveBeenCalledWith({
      tag: 'w1:c1',
      title: expect.any(String),
      body: 'Fix the bug',
      target: { workspaceId: 'w1', conversationId: 'c1' }
    })

    state.listener?.({ ...change, status: 'running', previous: 'attention', notify: null, question: false })
    state.listener?.({ type: 'removed', wc, id: 'c1' })
    expect(push).toHaveBeenCalledTimes(1)

    state.muted = true
    state.listener?.({ ...change, notify: 'done', question: false, sessionTitle: 'x' })
    state.muted = false
    state.root = null
    state.listener?.({ ...change, notify: 'done', question: false, sessionTitle: 'x' })
    expect(push).toHaveBeenCalledTimes(1)
  })
})
