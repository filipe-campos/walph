// What the desktop streams to the relay: the workspace list whenever something a device shows changes (status, unread,
// pending requests, titles), and the full event flow of the conversations some device is looking at (`interest`).

import type { RemoteEvent, RemoteTarget } from '@shared/remote/types'
import type { ClaudeEvent } from '@shared/types'
import { onClaudeSessionEvent, onConversationEvent, onConversationStarted } from '../claude/registry'
import { onSettingsChange } from '../settings/state'
import { onWorkspaceEvent, workspaceOf } from '../window/windows'
import { setWatchedRoots } from './leases'
import { projectEvent } from './projection'
import { findRemoteWorkspace, listRemoteWorkspaces, remoteWorkspaceId } from './workspaces'

const WORKSPACES_DEBOUNCE_MS = 250

/** Events that change a line of the workspace list (the rest only matters to whoever follows the conversation). */
const SUMMARY_EVENTS: ReadonlySet<ClaudeEvent['type']> = new Set([
  'status',
  'permission',
  'permissionResolved',
  'permissionCancelled',
  'title',
  'sessionMeta',
  'init'
])

const keyOf = (workspaceId: string, conversationId: string): string => `${workspaceId}\n${conversationId}`

export interface RemoteEventStream {
  /** The conversations the devices are looking at now (replaces the previous set). */
  setInterest(targets: readonly RemoteTarget[]): void
  /** Sends the workspace list now (a fresh connection). */
  sendWorkspaces(): void
  stop(): void
}

export function startRemoteEvents(sink: (event: RemoteEvent) => void): RemoteEventStream {
  let interest = new Set<string>()
  let timer: NodeJS.Timeout | null = null

  const sendWorkspaces = (): void => {
    if (timer) clearTimeout(timer)
    timer = null
    sink({ type: 'workspaces', workspaces: listRemoteWorkspaces() })
  }
  const scheduleWorkspaces = (): void => {
    timer ??= setTimeout(sendWorkspaces, WORKSPACES_DEBOUNCE_MS)
  }

  const unsubscribers = [
    onConversationEvent((wc, event) => {
      const root = workspaceOf(wc)?.root
      if (!root) return
      const workspaceId = remoteWorkspaceId(root)
      if (interest.has(keyOf(workspaceId, event.id))) sink({ type: 'claude', workspaceId, event: projectEvent(event) })
      if (SUMMARY_EVENTS.has(event.type)) scheduleWorkspaces()
    }),
    onConversationStarted(() => scheduleWorkspaces()),
    onClaudeSessionEvent((event) => {
      if (event.type === 'removed') {
        const root = workspaceOf(event.wc)?.root
        if (root) sink({ type: 'conversationRemoved', workspaceId: remoteWorkspaceId(root), conversationId: event.id })
      }
      scheduleWorkspaces()
    }),
    onWorkspaceEvent(() => scheduleWorkspaces()),
    // `claude.allowBypassPermissions` decides whether the devices offer bypass.
    onSettingsChange(() => scheduleWorkspaces())
  ]

  return {
    setInterest(targets) {
      interest = new Set(targets.map((t) => keyOf(t.workspaceId, t.conversationId)))
      const roots = targets
        .map((t) => findRemoteWorkspace(t.workspaceId)?.root)
        .filter((root): root is string => root !== undefined)
      setWatchedRoots(roots)
    },
    sendWorkspaces,
    stop() {
      for (const off of unsubscribers) off()
      if (timer) clearTimeout(timer)
      timer = null
      interest = new Set()
      setWatchedRoots([])
    }
  }
}
