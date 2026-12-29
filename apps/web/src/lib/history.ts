// Older pages of a conversation, merged into the one on screen. Pure.
import type { ClaudeConversation } from '@shared/claude/conversation'
import type { RemoteHistoryPage } from '@shared/remote/types'

/**
 * Puts `page` before the messages already held. Null when the conversation no longer starts at `beforeUuid` (it was
 * replaced by a newer snapshot while the page was in flight): the page then answers a question nobody asks.
 */
export function prependHistory(
  conversation: ClaudeConversation,
  beforeUuid: string,
  page: RemoteHistoryPage
): ClaudeConversation | null {
  if (conversation.messages[0]?.uuid !== beforeUuid) return null
  const known = new Set(conversation.messages.map((m) => m.uuid))
  const older = page.messages.filter((m) => !known.has(m.uuid))
  if (older.length === 0) return conversation
  return {
    ...conversation,
    messages: [...older, ...conversation.messages],
    // A note records how many messages preceded it: the prepended ones push every position.
    notes: conversation.notes.map((n) => ({ ...n, at: n.at + older.length }))
  }
}
