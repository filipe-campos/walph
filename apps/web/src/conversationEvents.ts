// The events of a followed conversation: reduced into its state, with the text deltas batched per frame.
import { reduceEvent } from '@shared/claude/reducer'
import type { ClaudeEvent } from '@shared/types'
import { recordAgentTimes } from '@ui/claude/lib/claudeAgents'
import {
  agentTimes,
  consumeClosing,
  conversationOf,
  holdEvent,
  removeEntry,
  updateConversation
} from './conversationState'
import { afterFrame } from './lib/frame'
import { parentRoute } from './lib/route'
import { navigate } from './routerActions'
import { conversationKey, get } from './store'
import { notify } from './toasts'
import { t } from '@shared/i18n'

type Delta = Extract<ClaudeEvent, { type: 'delta' }>

/** Deltas arrive dozens of times a second; each render reprocesses the markdown, so they apply once per frame. */
const pending = new Map<string, Map<string, Delta>>()
let scheduled = false

/** Applies the queued text now: a read that replaces the conversation, or fails, must not lose it. */
export function flushDeltas(key?: string): void {
  const keys = key === undefined ? [...pending.keys()] : [key]
  for (const k of keys) {
    const batch = pending.get(k)
    if (!batch) continue
    pending.delete(k)
    const deltas = [...batch.values()]
    updateConversation(k, (conversation) => deltas.reduce(reduceEvent, conversation))
  }
}

function queueDelta(key: string, delta: Delta): void {
  const batch = pending.get(key) ?? new Map<string, Delta>()
  const slot = `${delta.kind}:${delta.index}`
  const previous = batch.get(slot)
  batch.set(slot, previous ? { ...delta, text: previous.text + delta.text } : delta)
  pending.set(key, batch)
  if (scheduled) return
  scheduled = true
  afterFrame(() => {
    scheduled = false
    flushDeltas()
  })
}

function applyEvent(key: string, event: ClaudeEvent): void {
  if (event.type === 'delta') {
    queueDelta(key, event)
    return
  }
  // Order matters: text already received comes before whatever this event says.
  flushDeltas(key)
  if (event.type === 'message') recordAgentTimes(agentTimes, event.message, Date.now())
  else if (event.type === 'notice') notify(event.message)
  updateConversation(key, (conversation) => reduceEvent(conversation, event))
}

export function handleClaudeEvent(desktopId: string, workspaceId: string, event: ClaudeEvent): void {
  const key = conversationKey(desktopId, workspaceId, event.id)
  if (holdEvent(key, event) || !conversationOf(key)) return
  applyEvent(key, event)
}

/** The events held during a snapshot that failed: they happened after what is shown, so they go on top of it. */
export function replayEvents(key: string, events: readonly ClaudeEvent[]): void {
  if (!conversationOf(key)) return
  for (const event of events) applyEvent(key, event)
}

export function handleConversationRemoved(desktopId: string, workspaceId: string, conversationId: string): void {
  const key = conversationKey(desktopId, workspaceId, conversationId)
  pending.delete(key)
  removeEntry(key)
  const own = consumeClosing(key)
  const { route } = get()
  const onScreen =
    route.name === 'conversation' &&
    route.desktopId === desktopId &&
    route.workspaceId === workspaceId &&
    route.conversationId === conversationId
  if (!onScreen) return
  if (!own) notify(t().web.conversation.ended)
  navigate(parentRoute(route), { replace: true })
}
