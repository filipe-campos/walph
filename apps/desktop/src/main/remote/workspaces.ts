// The open workspaces of every window as a remote device sees them, keyed by a hash of the folder: the `w1`, `w2` ids
// only last while the app runs, a device keeps its links across restarts.

import { createHash } from 'node:crypto'
import { basename } from 'node:path'
import type { WebContents } from 'electron'
import { pathKey } from '@shared/pathCompare'
import type { RemoteConversationSummary, RemoteWorkspace, RemoteWorkspaceId } from '@shared/remote/types'
import { conversationView } from '../claude/mirror'
import { conversationsOf, sessionStatesOf } from '../claude/registry'
import { getUserSettings } from '../settings/state'
import { allHosts, liveContents, type Workspace } from '../window/windows'
import { aggregateStatus } from '../workspace/aggregateStatus'

export function remoteWorkspaceId(root: string): RemoteWorkspaceId {
  return createHash('sha256').update(pathKey(root)).digest('base64url').slice(0, 22)
}

/** Workspaces with a folder, in window then tab order (a folder is open in at most one workspace). */
function workspacesWithRoot(): Array<Workspace & { root: string }> {
  return allHosts()
    .filter((host) => !host.closing)
    .flatMap((host) => host.workspaces)
    .filter((ws): ws is Workspace & { root: string } => ws.root !== null)
}

export function findRemoteWorkspace(id: unknown): (Workspace & { root: string }) | undefined {
  if (typeof id !== 'string') return undefined
  return workspacesWithRoot().find((ws) => remoteWorkspaceId(ws.root) === id)
}

function conversationsSummary(wc: WebContents): RemoteConversationSummary[] {
  return conversationsOf(wc).map((c) => {
    const view = conversationView(wc, c.id)
    return {
      id: c.id,
      sessionId: c.currentSessionId,
      title: view?.title ?? c.sessionTitle,
      status: view?.status ?? 'starting',
      agentStatus: c.agentStatus,
      unread: c.unread,
      pending: view?.permissions.length ?? 0,
      favorite: view?.favorite ?? false
    }
  })
}

export function listRemoteWorkspaces(): RemoteWorkspace[] {
  return workspacesWithRoot().map((ws) => {
    const wc = liveContents(ws)
    const { status, unread } = wc ? aggregateStatus(sessionStatesOf(wc)) : { status: 'idle' as const, unread: 0 }
    return {
      id: remoteWorkspaceId(ws.root),
      name: basename(ws.root) || ws.root,
      root: ws.root,
      branch: ws.branch,
      live: wc !== null,
      allowBypassPermissions: getUserSettings()['claude.allowBypassPermissions'],
      status,
      unread,
      conversations: wc ? conversationsSummary(wc) : []
    }
  })
}
