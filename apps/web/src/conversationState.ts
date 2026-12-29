// What the conversation modules share: the entries of the store and the module level bookkeeping that must not be
// store state (agent times, the snapshot gate).
import type { ClaudeConversation } from '@shared/claude/conversation'
import type { ClaudeEvent } from '@shared/types'
import { createAgentTimes, forgetAgentTimes } from '@ui/claude/lib/claudeAgents'
import { holdInOrder } from './lib/eventBuffer'
import { get, set, type ConversationEntry, type ConversationFailure } from './store'

/** First-seen times of the subagents. Their `toolUse` ids are unique, so one object serves every conversation. */
export const agentTimes = createAgentTimes()

interface Gate {
  token: number
  held: ClaudeEvent[]
}

/**
 * Conversations waiting for a snapshot, with the token of the request. Their events are held, not applied: if the
 * snapshot arrives it already contains them (they are discarded); if it fails they are replayed on what is shown.
 * Held events only live for as long as one call may take, so the list stays short.
 */
const awaiting = new Map<string, Gate>()
let tokens = 0

/** A request replacing a pending one inherits what was held: the older snapshot will never be applied. */
export function beginSnapshot(key: string): number {
  const token = ++tokens
  awaiting.set(key, { token, held: awaiting.get(key)?.held ?? [] })
  return token
}

/**
 * Closes the gate if `token` is still the current request and returns what was held meanwhile; `null` means a newer
 * request replaced it.
 */
export function endSnapshot(key: string, token: number): ClaudeEvent[] | null {
  const gate = awaiting.get(key)
  if (gate?.token !== token) return null
  awaiting.delete(key)
  return gate.held
}

/** Holds the event while a snapshot is awaited; false = no snapshot pending, the event is for the caller. */
export function holdEvent(key: string, event: ClaudeEvent): boolean {
  const gate = awaiting.get(key)
  if (!gate) return false
  holdInOrder(gate.held, event)
  return true
}

export function cancelSnapshot(key: string): void {
  awaiting.delete(key)
}

/** Sessions this device is closing itself: their removal is not news. */
const closing = new Set<string>()

export const markClosing = (key: string): void => void closing.add(key)
export const unmarkClosing = (key: string): void => void closing.delete(key)
export const consumeClosing = (key: string): boolean => closing.delete(key)

export function putEntry(key: string, entry: ConversationEntry): void {
  set((s) => ({ conversations: { ...s.conversations, [key]: entry } }))
}

export function patchEntry(key: string, patch: Partial<ConversationEntry>): void {
  set((s) => {
    const entry = s.conversations[key]
    return entry ? { conversations: { ...s.conversations, [key]: { ...entry, ...patch } } } : s
  })
}

function forgetTimes(key: string): void {
  const messages = get().conversations[key]?.conversation?.messages
  if (messages) forgetAgentTimes(agentTimes, messages)
}

/** The entry as an error: whatever it held (a conversation shown until now, say) is dropped. */
export function failEntry(key: string, failure: ConversationFailure): void {
  forgetTimes(key)
  putEntry(key, {
    status: 'error',
    conversation: null,
    hasMore: false,
    loadingMore: false,
    stale: false,
    failure
  })
}

export function removeEntry(key: string): void {
  forgetTimes(key)
  set((s) => {
    if (!(key in s.conversations)) return s
    const { [key]: _gone, ...rest } = s.conversations
    return { conversations: rest }
  })
}

export const conversationOf = (key: string): ClaudeConversation | null => get().conversations[key]?.conversation ?? null

export function updateConversation(
  key: string,
  update: (conversation: ClaudeConversation) => ClaudeConversation
): void {
  set((s) => {
    const entry = s.conversations[key]
    if (!entry?.conversation) return s
    const next = update(entry.conversation)
    return next === entry.conversation
      ? s
      : { conversations: { ...s.conversations, [key]: { ...entry, conversation: next } } }
  })
}
