import { describe, expect, it, vi } from 'vitest'
import type { WebContents } from 'electron'

let guard: ((wc: WebContents) => string | null) | null = null
const roots = new Map<WebContents, string | null>()

vi.mock('../window/evictionGuards', () => ({
  registerEvictionGuard: (_name: string, g: (wc: WebContents) => string | null) => (guard = g)
}))
vi.mock('../window/windows', () => ({
  workspaceOf: (wc: WebContents) => ({ root: roots.get(wc) ?? null })
}))

const { LEASE_GRACE_MS, registerRemoteLeases, setWatchedRoots, touchRoot } = await import('./leases')

describe('remote leases', () => {
  it('keeps watched folders loaded and the ones that left for the grace period', () => {
    registerRemoteLeases()
    const a = {} as WebContents
    const b = {} as WebContents
    roots.set(a, '/a')
    roots.set(b, '/b')
    const now = Date.now()
    setWatchedRoots(['/a'], now)
    expect(guard?.(a)).toBe('remoteWatched')
    expect(guard?.(b)).toBeNull()
    setWatchedRoots([], now)
    expect(guard?.(a)).toBe('remoteWatched')
    vi.useFakeTimers({ now: now + LEASE_GRACE_MS + 1 })
    expect(guard?.(a)).toBeNull()
    touchRoot('/b')
    expect(guard?.(b)).toBe('remoteWatched')
    vi.useRealTimers()
  })
})
