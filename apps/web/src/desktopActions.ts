// Desktops, their workspaces and the previous sessions of a workspace: what the home and the workspace screens list.
import type { RemoteDesktop, RemoteWorkspace } from '@shared/remote/types'
import type { ClaudeSessionSummary } from '@shared/types'
import { attempt } from './attempt'
import { rpc } from './link'
import { clearProjectFiles } from './projectFiles'
import { get, NO_WORKSPACES, set, workspaceKey } from './store'

// A list answer applies only if nothing newer (another load, an event) arrived while it was in flight.
const workspaceEpochs = new Map<string, number>()
const sessionEpochs = new Map<string, number>()

function bump(epochs: Map<string, number>, key: string): number {
  const next = (epochs.get(key) ?? 0) + 1
  epochs.set(key, next)
  return next
}

export function setWorkspaces(desktopId: string, list: readonly RemoteWorkspace[]): void {
  bump(workspaceEpochs, desktopId)
  set((s) => ({ workspaces: { ...s.workspaces, [desktopId]: { status: 'ready', list } } }))
}

export async function loadWorkspaces(desktopId: string): Promise<void> {
  const mine = bump(workspaceEpochs, desktopId)
  set((s) => {
    const prev = s.workspaces[desktopId]
    const list = prev?.list ?? NO_WORKSPACES
    return {
      workspaces: { ...s.workspaces, [desktopId]: { status: prev?.status === 'ready' ? 'ready' : 'loading', list } }
    }
  })
  const list = await attempt(() => rpc(desktopId).workspaces(), { quiet: true })
  if (workspaceEpochs.get(desktopId) !== mine) return
  set((s) => {
    const prev = s.workspaces[desktopId]
    if (list) return { workspaces: { ...s.workspaces, [desktopId]: { status: 'ready', list } } }
    // A failed refresh keeps what was shown; only a list never loaded turns into an error.
    if (prev?.status === 'ready') return s
    return { workspaces: { ...s.workspaces, [desktopId]: { status: 'error', list: prev?.list ?? NO_WORKSPACES } } }
  })
}

/**
 * The relay's desktop list: one that is gone is forgotten. Returns the desktops to read again: the ones that just came
 * online and the ones that reconnected (a new `connectedAt`), whose events of the gap were lost.
 */
export function setDesktops(next: readonly RemoteDesktop[]): readonly string[] {
  const previous = get().desktops
  const reconnected = next
    .filter((d) => d.online && !previous.some((p) => p.id === d.id && p.online && p.connectedAt === d.connectedAt))
    .map((d) => d.id)
  for (const id of reconnected) clearProjectFiles(id)
  const known = new Set(next.map((d) => d.id))
  set((s) => ({
    desktops: next,
    workspaces: Object.fromEntries(Object.entries(s.workspaces).filter(([id]) => known.has(id)))
  }))
  return reconnected
}

export async function loadSessions(desktopId: string, workspaceId: string): Promise<void> {
  const key = workspaceKey(desktopId, workspaceId)
  const mine = bump(sessionEpochs, key)
  set((s) => {
    const prev = s.sessions[key]
    return {
      sessions: {
        ...s.sessions,
        [key]: { status: prev?.status === 'ready' ? 'ready' : 'loading', list: prev?.list ?? [] }
      }
    }
  })
  const list = await attempt(() => rpc(desktopId).sessions(workspaceId), { quiet: true })
  if (sessionEpochs.get(key) !== mine) return
  set((s) => {
    const prev = s.sessions[key]
    if (list) return { sessions: { ...s.sessions, [key]: { status: 'ready', list } } }
    if (prev?.status === 'ready') return s
    return { sessions: { ...s.sessions, [key]: { status: 'error', list: prev?.list ?? [] } } }
  })
}

function patchSession(key: string, sessionId: string, patch: Partial<ClaudeSessionSummary>): void {
  set((s) => {
    const entry = s.sessions[key]
    if (!entry) return s
    const list = entry.list.map((session) => (session.sessionId === sessionId ? { ...session, ...patch } : session))
    return { sessions: { ...s.sessions, [key]: { ...entry, list } } }
  })
}

/** Stars or unstars a previous session; undone if the desktop refuses. */
export async function setSessionFavorite(
  desktopId: string,
  workspaceId: string,
  sessionId: string,
  favorite: boolean
): Promise<void> {
  const key = workspaceKey(desktopId, workspaceId)
  patchSession(key, sessionId, { favorite })
  await attempt(() => rpc(desktopId).setSessionMeta(workspaceId, sessionId, { favorite }), {
    onError: () => patchSession(key, sessionId, { favorite: !favorite })
  })
}
