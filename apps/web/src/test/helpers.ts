import { vi } from 'vitest'
import { createConversation, type ClaudeConversation } from '@shared/claude/conversation'
import { desktopRpcSpec, type DesktopRpcApi, type DesktopRpcMethod } from '@shared/remote/rpc'
import type { RemoteDesktop, RemoteTarget, RemoteWorkspace } from '@shared/remote/types'
import type { ClaudeMessage } from '@shared/types'
import { resetDrafts } from '../drafts'
import { setLink, type Link } from '../link'
import { clearProjectFiles } from '../projectFiles'
import { initialState, set, useStore } from '../store'

type Handler = (...args: unknown[]) => unknown

export interface FakeLink extends Link {
  /** Subscriptions and calls in the order they happened. */
  log: string[]
  calls: Array<{ desktopId: string; method: string; args: unknown[] }>
  /** Every call to `method`, as its argument lists. */
  argsOf(method: DesktopRpcMethod): unknown[][]
  handlers: Partial<Record<DesktopRpcMethod, Handler>>
}

/** A connection whose calls are answered by `handlers` (undefined when a method has none). */
export function installFakeLink(handlers: Partial<Record<DesktopRpcMethod, Handler>> = {}): FakeLink {
  const link: FakeLink = {
    log: [],
    calls: [],
    handlers,
    argsOf: (method) => link.calls.filter((c) => c.method === method).map((c) => c.args),
    api: (desktopId) => {
      const methods = Object.keys(desktopRpcSpec) as DesktopRpcMethod[]
      return Object.fromEntries(
        methods.map((method) => [
          method,
          (...args: unknown[]) => {
            link.calls.push({ desktopId, method, args })
            link.log.push(`rpc ${method}`)
            return Promise.resolve().then(() => link.handlers[method]?.(...args))
          }
        ])
      ) as unknown as DesktopRpcApi
    },
    subscribe: (desktopId: string, target: RemoteTarget) => {
      link.log.push(`subscribe ${desktopId}/${target.workspaceId}/${target.conversationId}`)
      return () => void link.log.push(`unsubscribe ${desktopId}/${target.workspaceId}/${target.conversationId}`)
    },
    reconnectNow: vi.fn(),
    probe: vi.fn(),
    stop: vi.fn()
  }
  setLink(link)
  return link
}

export function resetStore(): void {
  setLink(null)
  localStorage.clear()
  resetDrafts()
  clearProjectFiles()
  history.replaceState(null, '', '/')
  useStore.setState(initialState(), true)
}

export const desktop = (id: string, online = true, connectedAt: number | null = online ? 1 : null): RemoteDesktop => ({
  id,
  name: `Desktop ${id}`,
  online,
  platform: 'darwin',
  appVersion: '1.0.0',
  lastSeenAt: null,
  connectedAt
})

export function workspace(id: string, extra: Partial<RemoteWorkspace> = {}): RemoteWorkspace {
  return {
    id,
    name: `ws-${id}`,
    root: `/home/dev/${id}`,
    branch: 'main',
    live: true,
    allowBypassPermissions: false,
    status: 'idle',
    unread: 0,
    conversations: [],
    ...extra
  }
}

export const message = (uuid: string, role: 'user' | 'assistant' = 'assistant'): ClaudeMessage => ({
  uuid,
  role,
  blocks: [{ type: 'text', text: uuid }],
  parentToolUseId: null
})

export function conversation(
  id: string,
  extra: Partial<ClaudeConversation> = {},
  uuids: string[] = []
): ClaudeConversation {
  return {
    ...createConversation(
      { id, messages: uuids.map((uuid) => message(uuid)), favorite: false, title: 'Title' },
      { permissionMode: 'default', model: 'opus', sessionId: `s-${id}` }
    ),
    ready: true,
    mcpReady: true,
    status: 'idle',
    ...extra
  }
}

export const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

/** The store as it is after the socket opened and the relay listed `desktops`. */
export function connected(...desktops: RemoteDesktop[]): void {
  set({ boot: 'ready', link: 'open', desktops })
}

export function stubMatchMedia(matches: Record<string, boolean> = {}): void {
  vi.stubGlobal('matchMedia', (query: string): Partial<MediaQueryList> => ({
    matches: matches[query] ?? false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn()
  }))
}
