import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaudePermissionRequest } from '@shared/types'

const wc = { id: 1 }
const ws = { id: 'w1', root: '/repo' }
const conversation = {
  id: 'c1',
  isOpen: true,
  currentSessionId: 's1',
  controlState: { model: '', permissionMode: 'default' as string, effort: null },
  send: vi.fn(async () => 'uuid-1'),
  respond: vi.fn(() => true),
  pendingRequest: vi.fn<(id: string) => ClaudePermissionRequest | undefined>(),
  setPermissionMode: vi.fn(async () => undefined),
  setModel: vi.fn(async () => undefined),
  setEffort: vi.fn(async () => undefined),
  interrupt: vi.fn(async () => undefined),
  stopTask: vi.fn(async () => undefined),
  slashCommands: vi.fn(async () => [{ name: 'review' }]),
  contextUsage: vi.fn(async () => null),
  usage: vi.fn(async () => null),
  rewind: vi.fn(async () => ({ filesChanged: ['/repo/a.ts'], messages: [] })),
  mcp: {
    status: vi.fn(async () => []),
    toggle: vi.fn(async () => []),
    reconnect: vi.fn(async () => []),
    authenticate: vi.fn(async () => ({ authUrl: 'https://auth.example', awaitingCallback: true })),
    submitCallback: vi.fn(async () => []),
    clearAuth: vi.fn(async () => []),
    add: vi.fn(async () => []),
    remove: vi.fn(async () => [])
  }
}
const mirror: { view: unknown } = vi.hoisted(() => ({ view: undefined }))
const sessions = vi.hoisted(() => ({
  conversationMarkdown: vi.fn(() => ({ fileName: 'chat.md', markdown: '# chat' })),
  forkConversation: vi.fn(async () => 'forked'),
  listSessions: vi.fn(async () => [{ sessionId: 's1' }]),
  updateSessionMeta: vi.fn(async () => undefined)
}))
const markConversationRead = vi.hoisted(() => vi.fn())
const restartEveryView = vi.hoisted(() => vi.fn(async () => undefined))
const favorites = vi.hoisted(() => ({
  load: vi.fn(async () => []),
  save: vi.fn(async (_root: string, list: unknown) => list)
}))
const send = vi.hoisted(() => vi.fn())
const auth = vi.hoisted(() => ({
  remoteAuthStatus: vi.fn(async () => ({ loggedIn: true })),
  remoteSignOut: vi.fn(async () => undefined),
  remoteLoginCommand: vi.fn(async () => ({ file: 'claude', args: ['auth', 'login'], env: {} }))
}))
const login = vi.hoisted(() => ({
  startRemoteLogin: vi.fn(async (_launch: unknown, _onSignedIn: () => void) => ({
    loginId: 'l1',
    url: 'https://claude.ai/oauth?code=true'
  })),
  submitRemoteLoginCode: vi.fn(async () => undefined),
  cancelRemoteLogin: vi.fn()
}))
const fileList = vi.hoisted(() => ({ files: ['a.ts', 'src/b.ts'], truncated: false }))
const state = {
  openFiles: [] as Array<{ path: string; dirty: boolean }>,
  activeFile: null as string | null,
  disk: 'old\n' as string | null,
  live: true
}
const requestFromView = vi.fn(async () => 'c2')

vi.mock('./workspaces', () => ({
  findRemoteWorkspace: (id: unknown) => (id === 'w1' ? ws : undefined),
  listRemoteWorkspaces: () => []
}))
vi.mock('../window/windows', () => ({
  liveContents: () => (state.live ? wc : null),
  loadWorkspaceInBackground: async () => wc
}))
vi.mock('../claude/registry', () => ({
  conversationsOf: () => [conversation],
  editorContextOf: () => ({ activeFile: state.activeFile, selection: null, openFiles: state.openFiles }),
  findConversation: (_wc: unknown, id: unknown) => (id === 'c1' || id === 'c2' ? conversation : undefined),
  markConversationRead,
  restartEveryView
}))
vi.mock('../claude/authCli', () => auth)
vi.mock('../claude/remoteLogin', () => login)
vi.mock('../window/send', () => ({ send }))
const invalidateFileList = vi.hoisted(() => vi.fn())
vi.mock('../files/fileListCache', () => ({ getFileList: async () => fileList, invalidateFileList }))
vi.mock('../fs/paths', () => ({
  resolveInsideRoot: async (root: string, path: string) => {
    if (path.startsWith('..')) throw new Error('outside')
    return `${root}/${path}`
  }
}))
vi.mock('../claude/remoteRequests', () => ({ requestFromView }))
vi.mock('../claude/safePath', () => ({ readTextOrNull: async () => state.disk }))
vi.mock('../claude/mirror', () => ({ conversationView: () => mirror.view }))
vi.mock('../claude/sessions', () => sessions)
vi.mock('../claude/stores', () => ({ favoriteCommands: () => favorites }))
vi.mock('./leases', () => ({ touchRoot: vi.fn() }))

const { createDesktopRpcHandlers } = await import('./dispatcher')
const rpc = createDesktopRpcHandlers()

const edit: ClaudePermissionRequest = {
  kind: 'edit',
  requestId: 'r1',
  toolName: 'Edit',
  path: '/repo/a.ts',
  original: 'old\n',
  proposed: 'new\n',
  isNewFile: false
}

beforeEach(() => {
  mirror.view = undefined
  conversation.controlState.permissionMode = 'default'
  state.openFiles = []
  state.activeFile = null
  state.disk = 'old\n'
  state.live = true
  conversation.pendingRequest.mockReturnValue(undefined)
})

describe('remote dispatcher', () => {
  it('unknown workspaces and conversations become protocol failures', async () => {
    await expect(rpc.send('nope', 'c1', { text: 'hi', images: [] })).rejects.toMatchObject({ code: 'workspaceGone' })
    await expect(rpc.send('w1', 'nope', { text: 'hi', images: [] })).rejects.toMatchObject({
      code: 'conversationGone'
    })
    state.live = false
    await expect(rpc.interrupt('w1', 'c1')).rejects.toMatchObject({ code: 'conversationGone' })
  })

  it('sends text and images, with the editor context only when asked', async () => {
    state.activeFile = '/repo/open.ts'
    await expect(rpc.send('w1', 'c1', { text: 'fix it', images: [] })).resolves.toBe('uuid-1')
    expect(conversation.send).toHaveBeenLastCalledWith({
      text: 'fix it',
      attachments: [],
      images: [],
      activeFile: null,
      selection: null
    })
    await rpc.send('w1', 'c1', { text: 'this', images: [], autoContext: true })
    expect(conversation.send).toHaveBeenLastCalledWith(expect.objectContaining({ activeFile: '/repo/open.ts' }))
    await expect(rpc.send('w1', 'c1', { text: 'x', images: 'no' })).rejects.toThrow()
  })

  it('local commands are the panel ones: the device runs them, the desktop does not refuse them', async () => {
    await expect(rpc.send('w1', 'c1', { text: '/compact', images: [] })).resolves.toBe('uuid-1')
  })

  it('attachments are workspace paths made absolute; anything else is refused', async () => {
    await rpc.send('w1', 'c1', {
      text: 'see',
      images: [],
      attachments: [{ path: 'src/b.ts', startLine: 2, endLine: 4 }]
    })
    expect(conversation.send).toHaveBeenLastCalledWith(
      expect.objectContaining({ attachments: [{ path: '/repo/src/b.ts', startLine: 2, endLine: 4 }] })
    )
    await expect(rpc.send('w1', 'c1', { text: 'x', images: [], attachments: [{ path: '../etc' }] })).rejects.toThrow(
      'outside'
    )
    await expect(rpc.send('w1', 'c1', { text: 'x', images: [], attachments: 'a.ts' })).rejects.toMatchObject({
      code: 'badRequest'
    })
    await expect(rpc.send('w1', 'c1', { text: 'x', images: [], attachments: [{ path: 3 }] })).rejects.toMatchObject({
      code: 'badRequest'
    })
  })

  it('bypass goes through like in the window, which checks the setting', async () => {
    await rpc.setPermissionMode('w1', 'c1', 'bypassPermissions')
    expect(conversation.setPermissionMode).toHaveBeenLastCalledWith('bypassPermissions')
    requestFromView.mockClear()
    await rpc.open('w1', { permissionMode: 'bypassPermissions' })
    expect(requestFromView).toHaveBeenCalledWith(
      wc,
      { kind: 'open', root: '/repo', options: { permissionMode: 'bypassPermissions' } },
      85_000
    )
  })

  it('opens through the view, or returns the conversation already resuming that session', async () => {
    requestFromView.mockClear()
    await expect(rpc.open('w1', {})).resolves.toEqual({ conversationId: 'c2', sessionId: 's1' })
    expect(requestFromView).toHaveBeenCalledWith(wc, { kind: 'open', root: '/repo', options: {} }, 85_000)
    requestFromView.mockClear()
    await expect(rpc.open('w1', { resume: 's1' })).resolves.toEqual({ conversationId: 'c1', sessionId: 's1' })
    expect(requestFromView).not.toHaveBeenCalled()
  })

  it('approves an edit only while the file is still the one proposed against', async () => {
    conversation.pendingRequest.mockReturnValue(edit)
    state.openFiles = [{ path: '/repo/a.ts', dirty: true }]
    await expect(rpc.respond('w1', 'c1', 'r1', { behavior: 'allow' })).rejects.toMatchObject({ code: 'notAllowed' })
    expect(conversation.respond).not.toHaveBeenCalled()

    state.openFiles = []
    state.disk = 'changed\n'
    await expect(rpc.respond('w1', 'c1', 'r1', { behavior: 'allow' })).rejects.toMatchObject({ code: 'user' })
    expect(conversation.respond).toHaveBeenLastCalledWith('r1', expect.objectContaining({ behavior: 'deny' }))

    state.disk = 'old\r\n'
    await expect(rpc.respond('w1', 'c1', 'r1', { behavior: 'allow' })).resolves.toBe(true)
    expect(conversation.respond).toHaveBeenLastCalledWith('r1', { behavior: 'allow' }, { openUrl: false })
  })

  it('a denial goes through without the file checks', async () => {
    conversation.pendingRequest.mockReturnValue(edit)
    state.openFiles = [{ path: '/repo/a.ts', dirty: true }]
    await expect(rpc.respond('w1', 'c1', 'r1', { behavior: 'deny', message: 'no' })).resolves.toBe(true)
  })

  it('reads snapshots and older pages from the mirror', async () => {
    expect(() => rpc.snapshot('w1', 'c1')).toThrow(expect.objectContaining({ code: 'conversationGone' }))
    const message = (uuid: string) => ({
      uuid,
      role: 'user',
      parentToolUseId: null,
      blocks: [{ type: 'text', text: uuid }]
    })
    mirror.view = { messages: [message('m1'), message('m2')], notes: [], permissions: [] }
    await expect(rpc.snapshot('w1', 'c1')).resolves.toMatchObject({ hasMore: false })
    await expect(rpc.history('w1', 'c1', 'm2')).resolves.toEqual({ messages: [message('m1')], hasMore: false })
    await expect(rpc.history('w1', 'c1', 42)).resolves.toEqual({ messages: [], hasMore: false })
  })

  it('passes the conversation controls through, validated', async () => {
    await rpc.setModel('w1', 'c1', 'opus')
    await rpc.setEffort('w1', 'c1', null)
    await rpc.interrupt('w1', 'c1')
    await rpc.stopTask('w1', 'c1', 'task-1')
    await expect(rpc.commands('w1', 'c1')).resolves.toEqual([{ name: 'review' }])
    await expect(rpc.contextUsage('w1', 'c1')).resolves.toBeNull()
    await expect(rpc.usage('w1', 'c1')).resolves.toBeNull()
    expect(conversation.setModel).toHaveBeenCalledWith('opus')
    expect(conversation.stopTask).toHaveBeenCalledWith('task-1')
    await expect(rpc.setPermissionMode('w1', 'c1', 'nonsense')).rejects.toMatchObject({ code: 'badRequest' })
    await expect(rpc.respond('w1', 'c1', 7, { behavior: 'allow' })).rejects.toMatchObject({ code: 'badRequest' })
  })

  it('sessions, favorites, fork, meta, close and read work by workspace', async () => {
    await expect(rpc.sessions('w1')).resolves.toEqual([{ sessionId: 's1' }])
    await expect(rpc.favoriteCommands('w1')).resolves.toEqual([])
    await expect(rpc.fork('w1', 'c1')).resolves.toBe('forked')
    await rpc.setSessionMeta('w1', 'a1b2c3d4-e5f6-4a5b-8c7d-9e0f1a2b3c4d', { favorite: true })
    expect(sessions.updateSessionMeta).toHaveBeenCalledWith(wc, '/repo', 'a1b2c3d4-e5f6-4a5b-8c7d-9e0f1a2b3c4d', {
      favorite: true
    })
    await expect(rpc.setSessionMeta('w1', 'not a session', {})).rejects.toMatchObject({ code: 'badRequest' })
    await rpc.close('w1', 'c1')
    expect(requestFromView).toHaveBeenLastCalledWith(wc, { kind: 'close', root: '/repo', id: 'c1' }, 10_000)
    await rpc.markRead('w1', 'c1')
    expect(markConversationRead).toHaveBeenCalledWith(wc, 'c1', 'remote')
    await expect(rpc.workspaces()).resolves.toEqual([])
  })

  it('accepts a URL elicitation: the device opens the page', async () => {
    conversation.pendingRequest.mockReturnValue({
      kind: 'elicitation',
      requestId: 'e1',
      serverName: 'srv',
      message: 'Log in',
      mode: 'url',
      url: 'https://login.example',
      fields: []
    } as never)
    await expect(rpc.respond('w1', 'c1', 'e1', { behavior: 'elicitation', action: 'accept' })).resolves.toBe(true)
    expect(conversation.respond).toHaveBeenLastCalledWith(
      'e1',
      { behavior: 'elicitation', action: 'accept' },
      { openUrl: false }
    )
  })

  it('drives the MCP servers, never opening the computer browser for a login', async () => {
    await rpc.mcpStatus('w1', 'c1')
    await rpc.mcpToggle('w1', 'c1', 'docs', false)
    await rpc.mcpReconnect('w1', 'c1', 'docs')
    await expect(rpc.mcpAuthenticate('w1', 'c1', 'docs')).resolves.toEqual({
      authUrl: 'https://auth.example',
      awaitingCallback: true
    })
    await rpc.mcpSubmitCallback('w1', 'c1', 'docs', 'http://localhost:3000/callback?code=x')
    await rpc.mcpClearAuth('w1', 'c1', 'docs')
    await rpc.mcpAdd('w1', 'c1', { name: 'web', scope: 'project', transport: 'http', url: 'https://mcp.example' })
    await rpc.mcpRemove('w1', 'c1', 'web', 'project')
    expect(conversation.mcp.toggle).toHaveBeenCalledWith('docs', false)
    expect(conversation.mcp.authenticate).toHaveBeenCalledWith('docs', { openBrowser: false })
    expect(conversation.mcp.remove).toHaveBeenCalledWith('web', 'project')
    await expect(rpc.mcpToggle('w1', 'c1', 'docs', 'yes')).rejects.toThrow()
  })

  it('rewinds, exports and lists the project files', async () => {
    await expect(rpc.rewind('w1', 'c1', 'm1', { code: true, conversation: true })).resolves.toEqual({
      filesChanged: ['/repo/a.ts']
    })
    expect(conversation.rewind).toHaveBeenCalledWith('m1', { code: true, conversation: true })
    await expect(rpc.rewind('w1', 'c1', 5, { code: true, conversation: false })).rejects.toMatchObject({
      code: 'badRequest'
    })
    await expect(rpc.exportMarkdown('w1', 'c1')).resolves.toEqual({ fileName: 'chat.md', markdown: '# chat' })
    await expect(rpc.projectFiles('w1')).resolves.toEqual({ files: ['a.ts', 'src/b.ts'], truncated: false })
    expect(invalidateFileList).not.toHaveBeenCalled()
    // A dormant workspace has no watcher keeping the cached list fresh.
    state.live = false
    await rpc.projectFiles('w1')
    expect(invalidateFileList).toHaveBeenCalledWith('/repo')
  })

  it('caps a huge file list by count and by size', async () => {
    const before = fileList.files
    fileList.files = Array.from({ length: 20_001 }, (_, i) => `f${i}`)
    const list = await rpc.projectFiles('w1')
    expect(list.files).toHaveLength(20_000)
    expect(list.truncated).toBe(true)
    fileList.files = Array.from({ length: 100 }, (_, i) => `${'d/'.repeat(30_000)}${i}`)
    const long = await rpc.projectFiles('w1')
    expect(long.files.length).toBeLessThan(100)
    expect(long.truncated).toBe(true)
    fileList.files = before
  })

  it('saves favorite commands and tells the window', async () => {
    const commands = [{ name: 'review', icon: 'star' }]
    await rpc.setFavoriteCommands('w1', commands)
    expect(favorites.save).toHaveBeenCalledWith('/repo', expect.any(Array))
    expect(send).toHaveBeenCalledWith(wc, 'claude:favoriteCommandsChanged', '/repo')
    send.mockClear()
    state.live = false
    await rpc.setFavoriteCommands('w1', [])
    expect(send).not.toHaveBeenCalled()
  })

  it('reads the account and signs out, restarting every window', async () => {
    await expect(rpc.authStatus('w1')).resolves.toEqual({ loggedIn: true })
    expect(auth.remoteAuthStatus).toHaveBeenCalledWith('/repo')
    await rpc.logout('w1')
    expect(auth.remoteSignOut).toHaveBeenCalledWith('/repo')
    expect(restartEveryView).toHaveBeenCalled()
  })

  it('signs in with the flags chosen on the device and restarts the conversations when done', async () => {
    restartEveryView.mockClear()
    await expect(rpc.loginStart('w1', { method: 'console', email: 'me@example.com' })).resolves.toEqual({
      loginId: 'l1',
      url: 'https://claude.ai/oauth?code=true'
    })
    expect(auth.remoteLoginCommand).toHaveBeenCalledWith('/repo')
    const [launch, onSignedIn] = login.startRemoteLogin.mock.calls.at(-1) ?? []
    expect(launch).toEqual({
      file: 'claude',
      args: ['auth', 'login', '--console', '--email', 'me@example.com'],
      env: {},
      cwd: '/repo'
    })
    onSignedIn?.()
    expect(restartEveryView).toHaveBeenCalled()
    await rpc.loginStart('w1', { method: 'rm -rf' })
    expect(login.startRemoteLogin.mock.calls.at(-1)?.[0]).toMatchObject({ args: ['auth', 'login'] })
    await expect(rpc.loginStart('w1', { email: '-x@evil' })).rejects.toMatchObject({ code: 'badRequest' })
    await rpc.loginSubmitCode('w1', 'l1', 'abc#123')
    expect(login.submitRemoteLoginCode).toHaveBeenCalledWith('l1', 'abc#123')
    await rpc.loginCancel('w1', 'l1')
    expect(login.cancelRemoteLogin).toHaveBeenCalledWith('l1')
    expect(() => rpc.loginCancel('nope', 'l1')).toThrow(expect.objectContaining({ code: 'workspaceGone' }))
  })
})
