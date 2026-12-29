// Following a conversation: subscribe first, then read its snapshot (the socket order makes the desktop see the
// subscription before the call, so no event falls in between). Events of the conversation that arrive meanwhile are
// held: the snapshot already contains them, unless it fails, and then they go on top of what is shown
// (`conversationEvents.ts`). Everything on screen is read again whenever the connection or a desktop comes back, and a
// page that is hidden stops following, so the relay pushes notifications to this device instead.
import type { ClaudeEvent } from '@shared/types'
import { rpc, subscribeTo } from './link'
import { attempt } from './attempt'
import {
  beginSnapshot,
  cancelSnapshot,
  conversationOf,
  endSnapshot,
  failEntry,
  patchEntry,
  putEntry
} from './conversationState'
import { flushDeltas, replayEvents } from './conversationEvents'
import { failureCode } from './lib/errors'
import { prependHistory } from './lib/history'
import { conversationKey, get, type ConversationFailure } from './store'

interface Watch {
  key: string
  desktopId: string
  workspaceId: string
  conversationId: string
  count: number
  /** Unsubscribes; `null` while the page is hidden. */
  release: (() => void) | null
  retry: ReturnType<typeof setTimeout> | null
  /** Failed reads in a row, for the backoff. */
  failures: number
}

const watches = new Map<string, Watch>()

const RETRY_BASE_MS = 2_000
const RETRY_MAX_MS = 30_000

function failureOf(err: unknown): ConversationFailure {
  const code = failureCode(err)
  if (code === 'conversationGone' || code === 'workspaceGone') return 'gone'
  return code === 'desktopOffline' ? 'offline' : 'other'
}

function clearRetry(watch: Watch): void {
  if (watch.retry) clearTimeout(watch.retry)
  watch.retry = null
}

function scheduleRetry(watch: Watch): void {
  clearRetry(watch)
  const delay = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** watch.failures++)
  watch.retry = setTimeout(() => {
    watch.retry = null
    if (watches.get(watch.key) === watch && watch.release && get().link === 'open') void readSnapshot(watch)
  }, delay)
}

/** A read that failed: what is shown stays, with the events it missed on top; a conversation that is gone leaves. */
function readFailed(watch: Watch, failure: ConversationFailure, held: readonly ClaudeEvent[]): void {
  const { key } = watch
  // The session no longer exists on the desktop: dropped even when shown, so the page leaves it (and takes no input).
  if (failure === 'gone' || !conversationOf(key)) {
    failEntry(key, failure)
    return
  }
  replayEvents(key, held)
  patchEntry(key, { stale: true })
  if (failure === 'other') scheduleRetry(watch)
}

async function readSnapshot(watch: Watch): Promise<void> {
  const { key, desktopId, workspaceId, conversationId } = watch
  clearRetry(watch)
  flushDeltas(key)
  const token = beginSnapshot(key)
  try {
    const snapshot = await rpc(desktopId).snapshot(workspaceId, conversationId)
    if (endSnapshot(key, token) === null) return
    watch.failures = 0
    putEntry(key, {
      status: 'ready',
      conversation: snapshot.conversation,
      hasMore: snapshot.hasMore,
      loadingMore: false,
      stale: false,
      failure: null
    })
  } catch (err) {
    const held = endSnapshot(key, token)
    if (held) readFailed(watch, failureOf(err), held)
  }
}

const subscribeWatch = ({ desktopId, workspaceId, conversationId }: Watch): (() => void) =>
  subscribeTo(desktopId, { workspaceId, conversationId })

/**
 * Starts following a conversation (a screen showing it). Returns the stop. The first snapshot waits for the connection:
 * with the socket closed, the hello that follows every connection reads it.
 */
export function watchConversation(desktopId: string, workspaceId: string, conversationId: string): () => void {
  const key = conversationKey(desktopId, workspaceId, conversationId)
  let watch = watches.get(key)
  if (watch) watch.count++
  else {
    const created: Watch = {
      key,
      desktopId,
      workspaceId,
      conversationId,
      count: 1,
      release: null,
      retry: null,
      failures: 0
    }
    watch = created
    watches.set(key, created)
    const known = get().conversations[key]
    if (!known)
      putEntry(key, {
        status: 'loading',
        conversation: null,
        hasMore: false,
        loadingMore: false,
        stale: false,
        failure: null
      })
    else if (known.status === 'error') patchEntry(key, { status: 'loading', failure: null })
    // A hidden page follows nothing: `resumeWatches` subscribes and reads when it is shown.
    if (get().visible) {
      created.release = subscribeWatch(created)
      if (get().link === 'open') void readSnapshot(created)
    }
  }
  const held = watch
  let stopped = false
  return () => {
    if (stopped) return
    stopped = true
    if (--held.count > 0) return
    held.release?.()
    held.release = null
    clearRetry(held)
    watches.delete(key)
    cancelSnapshot(key)
  }
}

const onlineDesktops = (): Set<string> =>
  new Set(
    get()
      .desktops.filter((d) => d.online)
      .map((d) => d.id)
  )

/** Reads again the conversations on screen (all of them, or the ones of one desktop). */
export function resyncConversations(onlyDesktopId?: string): void {
  const online = onlineDesktops()
  for (const watch of watches.values()) {
    if (!watch.release || (onlyDesktopId !== undefined && watch.desktopId !== onlyDesktopId)) continue
    if (online.has(watch.desktopId)) void readSnapshot(watch)
  }
}

/** The page is hidden: the conversations on screen are unsubscribed, which tells the relay nobody is watching them. */
export function suspendWatches(): void {
  for (const watch of watches.values()) {
    watch.release?.()
    watch.release = null
    clearRetry(watch)
    cancelSnapshot(watch.key)
  }
}

/** The page is shown again: follows what is on screen once more and reads it, since events were missed. */
export function resumeWatches(): void {
  const online = onlineDesktops()
  const open = get().link === 'open'
  for (const watch of watches.values()) {
    if (watch.release) continue
    watch.release = subscribeWatch(watch)
    if (open && online.has(watch.desktopId)) void readSnapshot(watch)
  }
}

/** Asks the desktop for the page of messages before the first one held. */
export async function loadEarlier(desktopId: string, workspaceId: string, conversationId: string): Promise<void> {
  const key = conversationKey(desktopId, workspaceId, conversationId)
  const entry = get().conversations[key]
  const before = entry?.conversation?.messages[0]?.uuid
  if (!entry?.hasMore || entry.loadingMore || !before) return
  patchEntry(key, { loadingMore: true })
  const page = await attempt(() => rpc(desktopId).history(workspaceId, conversationId, before), {
    onError: () => patchEntry(key, { loadingMore: false })
  })
  if (!page) return
  const current = conversationOf(key)
  const merged = current ? prependHistory(current, before, page) : null
  // No merge: a newer snapshot replaced the list while the page was in flight, so its start moved.
  if (merged)
    patchEntry(key, { conversation: merged, loadingMore: false, hasMore: page.hasMore && page.messages.length > 0 })
  else patchEntry(key, { loadingMore: false })
}
