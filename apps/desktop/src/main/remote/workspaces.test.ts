import { describe, expect, it, vi } from 'vitest'

const wc = { id: 1 }
const live = { id: 'w1', root: '/repo', branch: 'main', view: {} }
const dormant = { id: 'w2', root: '/other', branch: null, view: null }
const empty = { id: 'w3', root: null, branch: null, view: null }

vi.mock('../window/windows', () => ({
  allHosts: () => [
    { closing: false, workspaces: [live, dormant, empty] },
    { closing: true, workspaces: [{ id: 'w9', root: '/closing', branch: null, view: null }] }
  ],
  liveContents: (ws: { view: unknown }) => (ws.view ? wc : null)
}))
vi.mock('../claude/registry', () => ({
  conversationsOf: () => [
    { id: 'c1', currentSessionId: 's1', sessionTitle: 'Auto', agentStatus: 'attention', unread: 2 },
    { id: 'c2', currentSessionId: 's2', sessionTitle: 'Starting', agentStatus: 'running', unread: 0 }
  ],
  sessionStatesOf: () => [
    { status: 'attention', unread: 2 },
    { status: 'running', unread: 0 }
  ]
}))
const settings = vi.hoisted(() => ({ allowBypass: true }))
vi.mock('../settings/state', () => ({
  getUserSettings: () => ({ 'claude.allowBypassPermissions': settings.allowBypass })
}))
vi.mock('../claude/mirror', () => ({
  conversationView: (_wc: unknown, id: string) =>
    id === 'c1' ? { title: 'Fix it', status: 'working', favorite: true, permissions: [{}] } : undefined
}))

const { findRemoteWorkspace, listRemoteWorkspaces, remoteWorkspaceId } = await import('./workspaces')

describe('remote workspaces', () => {
  it('ids are a stable hash of the folder', () => {
    expect(remoteWorkspaceId('/repo')).toBe(remoteWorkspaceId('/repo'))
    expect(remoteWorkspaceId('/repo')).not.toBe(remoteWorkspaceId('/other'))
    expect(remoteWorkspaceId('/repo')).toMatch(/^[\w-]{22}$/)
  })

  it('lists the workspaces with a folder of the open windows, with the live conversations', () => {
    const list = listRemoteWorkspaces()
    expect(list.map((w) => w.root)).toEqual(['/repo', '/other'])
    expect(list[0]).toMatchObject({
      name: 'repo',
      branch: 'main',
      live: true,
      allowBypassPermissions: true,
      status: 'attention',
      unread: 2
    })
    expect(list[0]?.conversations).toEqual([
      {
        id: 'c1',
        sessionId: 's1',
        title: 'Fix it',
        status: 'working',
        agentStatus: 'attention',
        unread: 2,
        pending: 1,
        favorite: true
      },
      {
        id: 'c2',
        sessionId: 's2',
        title: 'Starting',
        status: 'starting',
        agentStatus: 'running',
        unread: 0,
        pending: 0,
        favorite: false
      }
    ])
    expect(list[1]).toMatchObject({ live: false, status: 'idle', unread: 0, conversations: [] })
  })

  it('offers bypass only while the user settings allow it', () => {
    settings.allowBypass = false
    expect(listRemoteWorkspaces().every((w) => !w.allowBypassPermissions)).toBe(true)
    settings.allowBypass = true
  })

  it('finds a workspace by its id', () => {
    expect(findRemoteWorkspace(remoteWorkspaceId('/other'))).toBe(dormant)
    expect(findRemoteWorkspace('nope')).toBeUndefined()
    expect(findRemoteWorkspace(42)).toBeUndefined()
  })
})
