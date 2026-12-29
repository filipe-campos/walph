import { afterEach, describe, expect, it, vi } from 'vitest'
import type { WebContents } from 'electron'
import type { ClaudeEvent } from '@shared/types'

type Fn = (...args: never[]) => void
const hooks = vi.hoisted(() => ({
  event: null as ((wc: unknown, event: unknown) => void) | null,
  started: null as Fn | null,
  session: null as ((event: Record<string, unknown>) => void) | null,
  workspace: null as Fn | null,
  settings: null as Fn | null,
  watched: [] as string[][]
}))

vi.mock('../claude/registry', () => ({
  onConversationEvent: (l: typeof hooks.event) => ((hooks.event = l), () => (hooks.event = null)),
  onConversationStarted: (l: Fn) => ((hooks.started = l), () => undefined),
  onClaudeSessionEvent: (l: typeof hooks.session) => ((hooks.session = l), () => undefined)
}))
vi.mock('../window/windows', () => ({
  onWorkspaceEvent: (l: Fn) => ((hooks.workspace = l), () => undefined),
  workspaceOf: (wc: { root?: string }) => (wc.root ? { root: wc.root } : null)
}))
vi.mock('../settings/state', () => ({
  onSettingsChange: (l: Fn) => ((hooks.settings = l), () => undefined)
}))
vi.mock('./leases', () => ({ setWatchedRoots: (roots: string[]) => hooks.watched.push(roots) }))
vi.mock('./workspaces', () => ({
  remoteWorkspaceId: (root: string) => `id:${root}`,
  findRemoteWorkspace: (id: string) => (id === 'id:/repo' ? { root: '/repo' } : undefined),
  listRemoteWorkspaces: () => [{ id: 'id:/repo' }]
}))

const { startRemoteEvents } = await import('./events')

afterEach(() => vi.useRealTimers())

const wc = { root: '/repo' } as unknown as WebContents
const title = (id: string): ClaudeEvent => ({ type: 'title', id, title: 'T' })

describe('remote event stream', () => {
  it('streams claude events only for the interest and the workspace list when a summary changes', () => {
    vi.useFakeTimers()
    const sink = vi.fn()
    const stream = startRemoteEvents(sink)
    stream.setInterest([{ workspaceId: 'id:/repo', conversationId: 'c1' }])
    expect(hooks.watched.at(-1)).toEqual(['/repo'])

    hooks.event?.(wc, title('c1'))
    hooks.event?.(wc, title('c2'))
    hooks.event?.({}, title('c1'))
    expect(sink.mock.calls.map(([e]) => e)).toEqual([{ type: 'claude', workspaceId: 'id:/repo', event: title('c1') }])

    vi.advanceTimersByTime(300)
    expect(sink).toHaveBeenLastCalledWith({ type: 'workspaces', workspaces: [{ id: 'id:/repo' }] })
    sink.mockClear()

    hooks.session?.({ type: 'removed', wc, id: 'c1' })
    expect(sink).toHaveBeenCalledWith({ type: 'conversationRemoved', workspaceId: 'id:/repo', conversationId: 'c1' })
    hooks.workspace?.()
    hooks.started?.()
    hooks.settings?.()
    vi.advanceTimersByTime(300)
    expect(sink.mock.calls.filter(([e]) => e.type === 'workspaces')).toHaveLength(1)

    stream.sendWorkspaces()
    stream.stop()
    expect(hooks.watched.at(-1)).toEqual([])
    expect(hooks.event).toBeNull()
  })
})
