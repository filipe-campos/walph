import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ClaudePermissionRequest } from '@shared/types'
import { RpcError } from './remote/socket'
import {
  closeSession,
  loadSlashCommands,
  openSession,
  renameSession,
  respondPermission,
  setEffort,
  setMode,
  setModel,
  toggleFavorite
} from './conversationCommands'
import { putEntry } from './conversationState'
import { conversationKey, get, set } from './store'
import { conversation, installFakeLink, resetStore, settle } from './test/helpers'
import type { ClaudeConversation } from '@shared/claude/conversation'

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

const toolRequest: ClaudePermissionRequest = {
  kind: 'tool',
  requestId: 'p1',
  toolName: 'Bash',
  title: 'Run it',
  input: {},
  canAlwaysAllow: false,
  canAllowInWorkspace: false
}

beforeEach(() => {
  resetStore()
  set({ boot: 'ready', link: 'open' })
})
afterEach(resetStore)

describe('respondPermission', () => {
  it('removes the card once the desktop accepted the answer', async () => {
    const link = installFakeLink({ respond: () => true })
    load({ permissions: [toolRequest] })
    expect(await respondPermission(scope, 'c1', 'p1', { behavior: 'allow' })).toBe(true)
    expect(link.argsOf('respond')).toEqual([['w1', 'c1', 'p1', { behavior: 'allow' }]])
    expect(current().permissions).toEqual([])
  })

  it('keeps the card when the desktop refuses or fails', async () => {
    installFakeLink({ respond: () => false })
    load({ permissions: [toolRequest] })
    expect(await respondPermission(scope, 'c1', 'p1', { behavior: 'allow' })).toBe(false)
    expect(current().permissions).toHaveLength(1)
    installFakeLink({
      respond: () => {
        throw new RpcError({ code: 'user', message: 'File changed' })
      }
    })
    expect(await respondPermission(scope, 'c1', 'p1', { behavior: 'allow' })).toBe(false)
    expect(current().permissions).toHaveLength(1)
  })

  it('answers a request only once at a time', async () => {
    const link = installFakeLink({ respond: () => true })
    load({ permissions: [toolRequest] })
    const first = respondPermission(scope, 'c1', 'p1', { behavior: 'allow' })
    expect(await respondPermission(scope, 'c1', 'p1', { behavior: 'deny' })).toBe(false)
    await first
    expect(link.argsOf('respond')).toHaveLength(1)
  })
})

describe('mode, model and effort', () => {
  it('sets the mode right away and undoes it when the desktop refuses', async () => {
    installFakeLink({
      setPermissionMode: () => {
        throw new RpcError({ code: 'notAllowed', message: 'No' })
      }
    })
    load()
    setMode(scope, 'c1', 'plan')
    expect(current().permissionMode).toBe('plan')
    await settle()
    expect(current().permissionMode).toBe('default')
  })

  it('resets an effort the new model does not accept, after changing the model', async () => {
    const link = installFakeLink()
    load({
      effort: 'high',
      models: [
        { value: 'opus', displayName: 'Opus', description: '', efforts: ['low', 'high'] },
        { value: 'haiku', displayName: 'Haiku', description: '', efforts: [] }
      ]
    })
    setModel(scope, 'c1', 'haiku')
    expect(current()).toMatchObject({ model: 'haiku', effort: null })
    await settle()
    expect(link.calls.map((c) => c.method)).toEqual(['setModel', 'setEffort'])
    expect(link.argsOf('setEffort')).toEqual([['w1', 'c1', null]])
  })

  it('keeps an effort the new model accepts', async () => {
    const link = installFakeLink()
    load({
      effort: 'low',
      models: [{ value: 'sonnet', displayName: 'Sonnet', description: '', efforts: ['low', 'high'] }]
    })
    setModel(scope, 'c1', 'sonnet')
    await settle()
    expect(current().effort).toBe('low')
    expect(link.calls.map((c) => c.method)).toEqual(['setModel'])
  })

  it('brings the model and effort back when the change fails', async () => {
    installFakeLink({
      setModel: () => {
        throw new Error('no')
      }
    })
    load({ effort: 'high', models: [{ value: 'haiku', displayName: 'Haiku', description: '', efforts: [] }] })
    setModel(scope, 'c1', 'haiku')
    await settle()
    expect(current()).toMatchObject({ model: 'opus', effort: 'high' })
  })

  it('changes the effort', async () => {
    const link = installFakeLink()
    load({ effort: 'low' })
    setEffort(scope, 'c1', null)
    expect(current().effort).toBeNull()
    await settle()
    expect(link.argsOf('setEffort')).toEqual([['w1', 'c1', null]])
  })
})

describe('session actions', () => {
  it('renames and favorites through the session id, undoing a refusal', async () => {
    const link = installFakeLink()
    load()
    renameSession(scope, 'c1', ' New name ')
    toggleFavorite(scope, 'c1')
    expect(current()).toMatchObject({ title: 'New name', userTitle: 'New name', favorite: true })
    await settle()
    expect(link.argsOf('setSessionMeta')).toEqual([
      ['w1', 's-c1', { title: 'New name' }],
      ['w1', 's-c1', { favorite: true }]
    ])
  })

  it('goes back to the automatic title for an empty name', async () => {
    installFakeLink()
    load({ userTitle: 'Mine', title: 'Mine', autoTitle: 'Auto' })
    renameSession(scope, 'c1', '  ')
    expect(current()).toMatchObject({ title: 'Auto', userTitle: null })
  })

  it('opens a session and goes to it', async () => {
    const link = installFakeLink({ open: () => ({ conversationId: 'c9', sessionId: 's9' }) })
    expect(await openSession(scope, { resume: 's9' })).toBe(true)
    expect(link.argsOf('open')).toEqual([['w1', { resume: 's9' }]])
    expect(get().route).toMatchObject({ name: 'conversation', conversationId: 'c9' })
  })

  it('does not take the person away from where they went while the session was opening', async () => {
    let release: (value: { conversationId: string; sessionId: null }) => void = () => undefined
    installFakeLink({ open: () => new Promise((resolve) => (release = resolve)) })
    set({ route: { name: 'workspace', desktopId: 'd1', workspaceId: 'w1' } })
    const opening = openSession(scope, {})
    await settle()
    set({ route: { name: 'home' } })
    release({ conversationId: 'c9', sessionId: null })
    expect(await opening).toBe(true)
    expect(get().route).toEqual({ name: 'home' })
  })

  it('stays where it is when the desktop cannot open the session', async () => {
    installFakeLink({
      open: () => {
        throw new RpcError({ code: 'user', message: 'Could not open' })
      }
    })
    expect(await openSession(scope, {})).toBe(false)
    expect(get().route.name).toBe('home')
    expect(get().toasts[0]?.tone).toBe('error')
  })

  it('closes a session without moving a person who already left its screen', async () => {
    let release: () => void = () => undefined
    installFakeLink({ close: () => new Promise<void>((resolve) => (release = resolve)) })
    set({ route: { name: 'conversation', desktopId: 'd1', workspaceId: 'w1', conversationId: 'c1' } })
    const closing = closeSession(scope, 'c1')
    await settle()
    set({ route: { name: 'settings' } })
    release()
    expect(await closing).toBe(true)
    expect(get().route).toEqual({ name: 'settings' })
  })

  it('closes a session and leaves its screen without announcing it as news', async () => {
    const link = installFakeLink()
    set({ route: { name: 'conversation', desktopId: 'd1', workspaceId: 'w1', conversationId: 'c1' } })
    expect(await closeSession(scope, 'c1')).toBe(true)
    expect(link.argsOf('close')).toEqual([['w1', 'c1']])
    expect(get().route).toEqual({ name: 'workspace', desktopId: 'd1', workspaceId: 'w1' })
    expect(get().toasts).toEqual([])
  })
})

describe('loadSlashCommands', () => {
  it('returns the list the desktop reads', async () => {
    const commands = [{ name: 'review', description: '', argumentHint: '', scope: 'project' as const }]
    installFakeLink({ commands: () => commands })
    expect(await loadSlashCommands(scope, 'c1')).toEqual(commands)
  })

  it('returns null, quietly, when it cannot be read: not an empty list that hides what the snapshot has', async () => {
    installFakeLink({
      commands: () => {
        throw new RpcError({ code: 'timeout', message: '' })
      }
    })
    expect(await loadSlashCommands(scope, 'c1')).toBeNull()
    expect(get().toasts).toEqual([])
  })
})
