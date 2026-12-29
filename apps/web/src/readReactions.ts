import { get, useStore } from './store'
import { conversationKey } from './store'
import { attempt } from './attempt'
import { rpc } from './link'

/**
 * Marks the session on screen as read on the desktop (its unread counter and the "done" status) once it has unread
 * activity, the tab is in the foreground and the connection is up.
 */
export function startReadReactions(): () => void {
  return useStore.subscribe(
    (s) => {
      const { route } = s
      if (route.name !== 'conversation' || !s.visible || s.link !== 'open') return null
      const key = conversationKey(route.desktopId, route.workspaceId, route.conversationId)
      return (s.conversations[key]?.conversation?.unread ?? 0) > 0 ? key : null
    },
    (key) => {
      const { route } = get()
      if (key === null || route.name !== 'conversation') return
      void attempt(() => rpc(route.desktopId).markRead(route.workspaceId, route.conversationId), { quiet: true })
    }
  )
}
