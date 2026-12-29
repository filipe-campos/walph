// Requests a remote device makes to a view's Claude panel (open or resume a session tab, close one). The panel owns its
// tabs, so main only asks (`claude:remoteRequest`) and waits for `claude:remoteDone`; a request the view can no longer
// answer (reload, crash, folder change, deadline) fails instead of hanging.

import { randomUUID } from 'node:crypto'
import type { WebContents } from 'electron'
import { t } from '@shared/i18n'
import { isNonEmptyString, isRecord } from '@shared/guards'
import type { ClaudeConversationId, ClaudeRemoteDone, ClaudeRemoteRequest } from '@shared/types'
import { UserError } from '../errors'
import { cancelRemoteRequest, queueRemoteRequest } from '../window/viewDelivery'
import { onViewDestroyed, onViewReset } from '../window/viewLifecycle'
import { findConversation } from './registry'

type WithoutId<T> = T extends unknown ? Omit<T, 'requestId'> : never
export type RemoteRequestInput = WithoutId<ClaudeRemoteRequest>

interface Waiting {
  wc: WebContents
  kind: ClaudeRemoteRequest['kind']
  delivered: boolean
  resolve(id: ClaudeConversationId): void
  fail(message: string): void
}

const waiting = new Map<string, Waiting>()

function failOf(wc: WebContents, deliveredOnly: boolean): void {
  for (const entry of [...waiting.values()])
    if (entry.wc === wc && (entry.delivered || !deliveredOnly)) entry.fail(t().remote.host.viewGone)
}

/** Asks the view and resolves with the conversation id it opened or closed; rejects with a translated `UserError`. */
export function requestFromView(
  wc: WebContents,
  input: RemoteRequestInput,
  timeoutMs: number
): Promise<ClaudeConversationId> {
  const requestId = randomUUID()
  return new Promise((resolve, reject) => {
    const finish = (): void => {
      clearTimeout(timer)
      waiting.delete(requestId)
    }
    const fail = (message: string): void => {
      finish()
      reject(new UserError(message))
    }
    const timer = setTimeout(() => {
      cancelRemoteRequest(wc, requestId)
      fail(t().remote.host.viewTimeout)
    }, timeoutMs)
    const entry: Waiting = {
      wc,
      kind: input.kind,
      delivered: false,
      resolve: (id) => {
        finish()
        resolve(id)
      },
      fail
    }
    waiting.set(requestId, entry)
    // A delivered request dies with the renderer (reload, crash); a queued one waits for the next page, unless the view
    // itself goes.
    onViewReset(wc, 'claude:remoteRequests', () => failOf(wc, true))
    onViewDestroyed(wc, 'claude:remoteRequests', () => failOf(wc, false))
    queueRemoteRequest(
      wc,
      { ...input, requestId },
      {
        onDrop: () => waiting.get(requestId)?.fail(t().remote.host.viewGone),
        onDeliver: () => void (entry.delivered = true)
      }
    )
  })
}

const MAX_ERROR_CHARS = 300

/** The panel's error for the device: an unexpected one carries its raw detail (maybe a local path), so it is replaced. */
function deviceMessage(error: string | undefined, fallback: string): string {
  if (!error || error.startsWith(t().common.unexpectedError(''))) return fallback
  return error.length > MAX_ERROR_CHARS ? `${error.slice(0, MAX_ERROR_CHARS - 1)}…` : error
}

function parseDone(raw: unknown): ClaudeRemoteDone | null {
  if (!isRecord(raw) || !isNonEmptyString(raw.requestId)) return null
  if (raw.id !== null && !isNonEmptyString(raw.id)) return null
  return {
    requestId: raw.requestId,
    id: raw.id,
    ...(isNonEmptyString(raw.error) ? { error: raw.error } : {})
  }
}

/** `claude:remoteDone` from the view: only the view that got the request can settle it. */
export function settleRemoteRequest(wc: WebContents, raw: unknown): void {
  const done = parseDone(raw)
  const entry = done ? waiting.get(done.requestId) : undefined
  if (!done || entry?.wc !== wc) return
  const fallback = entry.kind === 'open' ? t().remote.host.openFailed : t().remote.host.closeFailed
  if (done.id === null) return entry.fail(deviceMessage(done.error, fallback))
  // The tab the view reports must be a live conversation of this view (an open that failed midway is not).
  if (entry.kind === 'open' && !findConversation(wc, done.id)?.isOpen) return entry.fail(fallback)
  entry.resolve(done.id)
}
