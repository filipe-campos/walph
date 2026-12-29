import type { ClaudeConversation } from '@shared/claude/conversation'
import { useClaudeHost } from './claudeHost'

/**
 * A field of a conversation by id, with `fallback` when it does not exist. `pick` must return a reference already
 * stored in the conversation (never a new object) and `fallback` a constant, so the selector stays stable.
 */
export function useConversationField<T>(id: string | null, pick: (c: ClaudeConversation) => T, fallback: T): T {
  const { useConversationField: subscribe } = useClaudeHost()
  return subscribe(id, pick, fallback)
}
