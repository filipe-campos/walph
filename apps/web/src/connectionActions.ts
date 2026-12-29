// The connection to the relay and everything that follows from it: events routed to their owners, and the re-reads
// after a reconnection or a desktop coming back.
import type { SocketListeners } from './remote/socket'
import type { RemoteDesktop, RemoteEvent } from '@shared/remote/types'
import { currentDevice } from './remote/http'
import { handleClaudeEvent, handleConversationRemoved } from './conversationEvents'
import { resyncConversations } from './conversationSync'
import { loadWorkspaces, setDesktops, setWorkspaces } from './desktopActions'
import { createRelayLink, probeLink, reconnectNow, setLink, type Link } from './link'
import { get, initialState, set } from './store'

function handleEvent(desktopId: string, event: RemoteEvent): void {
  switch (event.type) {
    case 'workspaces':
      if (Array.isArray(event.workspaces)) setWorkspaces(desktopId, event.workspaces)
      break
    case 'claude':
      handleClaudeEvent(desktopId, event.workspaceId, event.event)
      break
    case 'conversationRemoved':
      handleConversationRemoved(desktopId, event.workspaceId, event.conversationId)
      break
  }
}

/** Everything on screen is read again: the socket just opened, so events may have been missed. */
function resyncAll(): void {
  for (const desktop of get().desktops) if (desktop.online) void loadWorkspaces(desktop.id)
  resyncConversations()
}

function handleDesktops(next: readonly RemoteDesktop[]): void {
  for (const id of setDesktops(next)) {
    void loadWorkspaces(id)
    resyncConversations(id)
  }
}

/** The relay stops answering for a device that was revoked elsewhere: the cookie says whether it is still paired. */
let verifying = false
async function verifyPairing(): Promise<void> {
  if (verifying) return
  verifying = true
  try {
    if ((await currentDevice()) === null) stopConnection('unpaired')
  } catch {
    // The relay itself is away: the socket keeps retrying.
  } finally {
    verifying = false
  }
}

const listeners: SocketListeners = {
  onState: (link) => {
    set({ link })
    if (link === 'closed') void verifyPairing()
  },
  onHello: ({ desktops, deviceName }) => {
    set((s) => ({ device: s.device ? { ...s.device, name: deviceName } : s.device }))
    setDesktops(desktops)
    resyncAll()
  },
  onDesktops: handleDesktops,
  onEvent: handleEvent
}

export function startConnection(create: (listeners: SocketListeners) => Link = createRelayLink): void {
  setLink(create(listeners))
}

/** Closes the connection; `unpaired` also forgets everything this browser knew (a revoked or signed out device). */
export function stopConnection(boot?: 'unpaired'): void {
  setLink(null)
  if (boot === 'unpaired') {
    const { route, locale, language, theme, themeKind, notifications } = get()
    set({ ...initialState(), boot, route, locale, language, theme, themeKind, notifications })
  } else set({ link: 'closed' })
}

/** The tab is back (or the network): a phone suspends sockets in the background, so make sure this one is alive. */
export function refreshConnection(): void {
  reconnectNow()
  probeLink()
}
