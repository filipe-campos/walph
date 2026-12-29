// What each conversation looks like to a client, kept in main by the same reducer the clients run: the snapshot a
// remote device gets when it starts following a conversation. Deltas are left out (the next complete message replaces
// them), so a device joining mid-answer sees the text once the message closes.

import type { WebContents } from 'electron'
import { createConversation, type ClaudeConversation as ClaudeConversationView } from '@shared/claude/conversation'
import { reduceEvent } from '@shared/claude/reducer'
import type { ClaudeConversationId, ClaudeEvent } from '@shared/types'
import { onClaudeSessionEvent, onConversationEvent, onConversationStarted } from './registry'

const views = new WeakMap<WebContents, Map<ClaudeConversationId, ClaudeConversationView>>()
// Events of a conversation still starting (`start()` has not returned the history yet), applied once it has.
const early = new WeakMap<WebContents, Map<ClaudeConversationId, ClaudeEvent[]>>()
// Conversations already removed: closing emits a last `status`/`permissionCancelled` that must not be buffered forever.
const removed = new WeakMap<WebContents, Set<ClaudeConversationId>>()

function mapOf<T>(store: WeakMap<WebContents, Map<ClaudeConversationId, T>>, wc: WebContents): Map<string, T> {
  let map = store.get(wc)
  if (!map) {
    map = new Map()
    store.set(wc, map)
  }
  return map
}

let started = false

export function startClaudeMirror(): void {
  if (started) return
  started = true
  onConversationEvent((wc, event) => {
    if (event.type === 'delta') return
    const map = mapOf(views, wc)
    const view = map.get(event.id)
    if (view) {
      map.set(event.id, reduceEvent(view, event))
      return
    }
    if (removed.get(wc)?.has(event.id)) return
    const pending = mapOf(early, wc)
    pending.set(event.id, [...(pending.get(event.id) ?? []), event])
  })
  onConversationStarted((wc, conversation, info) => {
    const { model, permissionMode, effort } = conversation.controlState
    const initial = createConversation(info, {
      model,
      permissionMode,
      effort,
      sessionId: conversation.currentSessionId
    })
    const buffered = early.get(wc)?.get(info.id) ?? []
    early.get(wc)?.delete(info.id)
    mapOf(views, wc).set(info.id, buffered.reduce(reduceEvent, initial))
  })
  onClaudeSessionEvent((event) => {
    if (event.type !== 'removed') return
    views.get(event.wc)?.delete(event.id)
    early.get(event.wc)?.delete(event.id)
    const gone = removed.get(event.wc) ?? new Set<ClaudeConversationId>()
    gone.add(event.id)
    removed.set(event.wc, gone)
  })
}

/** The conversation as a client sees it, or `undefined` (unknown, still starting or already removed). */
export function conversationView(wc: WebContents, id: ClaudeConversationId): ClaudeConversationView | undefined {
  return views.get(wc)?.get(id)
}
