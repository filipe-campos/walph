// Transcript pages for a remote device: the newest messages first, older ones on demand. A page starts at a prompt the
// user typed, so a tool call is never separated from its result.

import type { ClaudeConversation } from '@shared/claude/conversation'
import type { ClaudeMessage } from '@shared/types'

const PAGE_SIZE = 150
/** How far back a page may grow looking for the prompt that started the turn. */
const MAX_TURN_LOOKBACK = 400
/** Half a frame: what the projection leaves of each message can still add up over a page. */
const PAGE_BUDGET_CHARS = 4 * 1024 * 1024

const startsTurn = (m: ClaudeMessage): boolean =>
  m.role === 'user' && m.parentToolUseId === null && !m.blocks.some((b) => b.type === 'toolResult')

/** Index where the page of the messages before `end` starts. */
export function pageStart(
  messages: readonly ClaudeMessage[],
  end: number,
  size = PAGE_SIZE,
  budget = PAGE_BUDGET_CHARS
): number {
  let start = end
  let used = 0
  while (start > 0 && end - start < size) {
    used += JSON.stringify(messages[start - 1]).length
    // At least one message, even a big one: the frame guard refuses what still does not fit.
    if (used > budget && start < end) break
    start--
  }
  const floor = Math.max(0, start - MAX_TURN_LOOKBACK)
  while (start > floor && !startsTurn(messages[start] as ClaudeMessage)) start--
  return start
}

/** The conversation with only its newest page (notes rebased onto the page). */
export function newestPage(
  conv: ClaudeConversation,
  size = PAGE_SIZE
): { conversation: ClaudeConversation; hasMore: boolean } {
  const start = pageStart(conv.messages, conv.messages.length, size)
  if (start === 0) return { conversation: conv, hasMore: false }
  return {
    conversation: {
      ...conv,
      messages: conv.messages.slice(start),
      notes: conv.notes.filter((n) => n.at >= start).map((n) => ({ ...n, at: n.at - start }))
    },
    hasMore: true
  }
}

/** The page of messages right before `beforeUuid`; an unknown uuid gives an empty page. */
export function pageBefore(
  messages: readonly ClaudeMessage[],
  beforeUuid: string,
  size = PAGE_SIZE
): { messages: ClaudeMessage[]; hasMore: boolean } {
  const end = messages.findIndex((m) => m.uuid === beforeUuid)
  if (end <= 0) return { messages: [], hasMore: false }
  const start = pageStart(messages, end, size)
  return { messages: messages.slice(start, end), hasMore: start > 0 }
}
