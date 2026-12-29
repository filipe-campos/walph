// Workspaces a remote device is using must not hibernate under it (hibernating ends their conversations). Keyed by the
// folder: the view changes when a workspace hibernates and wakes up.

import { pathKey } from '@shared/pathCompare'
import { registerEvictionGuard } from '../window/evictionGuards'
import { workspaceOf } from '../window/windows'

/** How long a workspace stays protected after the last device stopped watching it (or after a remote open). */
export const LEASE_GRACE_MS = 10 * 60 * 1000

const watched = new Set<string>()
const graceUntil = new Map<string, number>()

function isLeased(root: string, now = Date.now()): boolean {
  const key = pathKey(root)
  if (watched.has(key)) return true
  const until = graceUntil.get(key)
  if (until === undefined) return false
  if (until > now) return true
  graceUntil.delete(key)
  return false
}

/** The folders the devices are watching now; the ones that left keep the grace period. */
export function setWatchedRoots(roots: readonly string[], now = Date.now()): void {
  const next = new Set(roots.map((root) => pathKey(root)))
  for (const key of watched) if (!next.has(key)) graceUntil.set(key, now + LEASE_GRACE_MS)
  watched.clear()
  for (const key of next) watched.add(key)
}

/** A remote action on the folder (open, send): protected for the grace period even if nobody subscribes. */
export function touchRoot(root: string, now = Date.now()): void {
  graceUntil.set(pathKey(root), now + LEASE_GRACE_MS)
}

let registered = false

export function registerRemoteLeases(): void {
  if (registered) return
  registered = true
  registerEvictionGuard('remote', (wc) => {
    const root = workspaceOf(wc)?.root
    return root && isLeased(root) ? 'remoteWatched' : null
  })
}
