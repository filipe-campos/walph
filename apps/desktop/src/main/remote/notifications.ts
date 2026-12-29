// Web Push for the paired devices: the same moments as the OS notification (finished, asked for something, failed),
// with the same short text. No dismiss: browsers punish pushes that show nothing; the web app closes the notification
// when the conversation is opened.

import type { RemotePush } from '@shared/remote/types'
import { onClaudeSessionEvent } from '../claude/registry'
import { notificationContent } from '../claude/sessionStatus'
import { workspaceOf } from '../window/windows'
import { remoteWorkspaceId } from './workspaces'

export function startRemoteNotifications(push: (push: RemotePush) => void): () => void {
  return onClaudeSessionEvent((event) => {
    if (event.type !== 'change' || !event.notify) return
    const ws = workspaceOf(event.wc)
    if (!ws?.root || ws.muted) return
    const workspaceId = remoteWorkspaceId(ws.root)
    const { title, body } = notificationContent(event.notify, event.sessionTitle, event.question)
    push({ tag: `${workspaceId}:${event.id}`, title, body, target: { workspaceId, conversationId: event.id } })
  })
}
