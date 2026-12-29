// Sending what the person typed. The local commands (`/clear`, `/mcp`, `/usage`, `/login`, `/logout`) never reach the
// CLI: this app answers them, like the desktop panel does.
import { localCommandOf, type LocalCommand } from '@shared/claude/localCommands'
import { addQueued, bindQueuedUuid, removeQueued, type QueuedMessage } from '@shared/claude/conversation'
import { t } from '@shared/i18n'
import type { RemoteAttachment, RemotePromptInput } from '@shared/remote/types'
import type { ClaudeImage } from '@shared/types'
import { attempt } from './attempt'
import { openLogin, askLogout } from './accountActions'
import { loadUsage } from './conversationCommands'
import { conversationOf, updateConversation } from './conversationState'
import { rpc } from './link'
import { openMcp } from './mcpActions'
import { clearSession, lastUserText } from './sessionActions'
import { conversationKey, type ConversationScope } from './store'
import { notify } from './toasts'

const keyOf = (scope: ConversationScope, id: string): string => conversationKey(scope.desktopId, scope.workspaceId, id)

let queueSeq = 0

/** What goes with the text besides images: workspace files and the computer's editor context. */
export interface PromptExtras {
  attachments?: readonly RemoteAttachment[]
  autoContext?: boolean
}

function runLocalCommand(scope: ConversationScope, id: string, command: LocalCommand): Promise<boolean> | boolean {
  switch (command) {
    case 'clear':
      return clearSession(scope, id)
    case 'usage':
      void loadUsage(scope, id)
      return true
    case 'mcp':
      openMcp(scope, id)
      return true
    case 'login':
      openLogin(scope)
      return true
    case 'logout':
      askLogout(scope)
      return true
  }
}

/** Sends the prompt; resolves `true` when the text may leave the box (sent, or handled here as a local command). */
export async function sendPrompt(
  scope: ConversationScope,
  id: string,
  text: string,
  images: readonly ClaudeImage[],
  extras: PromptExtras = {}
): Promise<boolean> {
  const key = keyOf(scope, id)
  const conversation = conversationOf(key)
  const trimmed = text.trim()
  const attachments = extras.attachments ?? []
  if (!conversation || (!trimmed && images.length === 0 && attachments.length === 0)) return false
  const local = images.length === 0 && attachments.length === 0 ? localCommandOf(trimmed) : null
  if (local) return runLocalCommand(scope, id, local)
  if (conversation.status === 'closed') {
    notify(t().claude.actions.conversationEnded)
    return false
  }
  const queueKey = `q${++queueSeq}`
  const item: QueuedMessage = { key: queueKey, text: trimmed, imageCount: images.length, uuid: null }
  updateConversation(key, (c) => addQueued(c, item))
  const input: RemotePromptInput = {
    text: trimmed,
    images: [...images],
    ...(attachments.length > 0 && { attachments: [...attachments] }),
    ...(extras.autoContext && { autoContext: true })
  }
  return attempt(
    async () => {
      const uuid = await rpc(scope.desktopId).send(scope.workspaceId, id, input)
      updateConversation(key, (c) => bindQueuedUuid(c, queueKey, uuid))
      return true
    },
    { fallback: false, onError: () => updateConversation(key, (c) => removeQueued(c, queueKey)) }
  )
}

/** "Compact context": `/compact` goes to the CLI like any message. */
export function compactSession(scope: ConversationScope, id: string): void {
  void sendPrompt(scope, id, '/compact', [])
}

/** "Try again" in the error banner: repeats the last message (without images). */
export function retryLastPrompt(scope: ConversationScope, id: string): void {
  const text = lastUserText(scope, id)
  if (!text) return notify(t().claude.actions.nothingToRepeat)
  updateConversation(keyOf(scope, id), (c) => (c.error ? { ...c, error: null } : c))
  void sendPrompt(scope, id, text, [])
}
