import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DirEntry, FsApi } from '@shared/types'
import { deferred } from '@ui/test/deferred'
import { installFakeApi } from './test/fakeApi'
import { fileTab } from './test/tabFixtures'

const readDir = vi.fn<FsApi['readDir']>()
installFakeApi({ fs: { readDir } })

const { useStore } = await import('./store')
const { resetStore } = await import('./test/resetStore')
const { startExplorerReactions } = await import('./explorerActions')

let stop: () => void
const state = () => useStore.getState()
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

function activate(path: string, id = path): void {
  useStore.setState((s) => ({ tabs: [...s.tabs.filter((t) => t.id !== id), fileTab({ id, path })], activeTabId: id }))
}

beforeEach(() => {
  resetStore()
  readDir.mockReset().mockResolvedValue([])
  useStore.setState({ root: '/r', expanded: { '/r': true } })
  stop = startExplorerReactions()
})

afterEach(() => stop())

describe('auto reveal of the active file', () => {
  it('expands the ancestors, requests the reveal and selects the file', async () => {
    activate('/r/src/lib/a.ts')
    await flush()
    expect(state().expanded['/r/src']).toBe(true)
    expect(state().expanded['/r/src/lib']).toBe(true)
    expect(state().requests.explorerReveal?.payload).toEqual({ path: '/r/src/lib/a.ts' })
    expect(state().explorerSelected).toBe('/r/src/lib/a.ts')
  })

  it('does nothing with explorer.autoReveal off', async () => {
    useStore.setState((s) => ({ settings: { ...s.settings, 'explorer.autoReveal': false } }))
    activate('/r/src/a.ts')
    await flush()
    expect(state().explorerSelected).toBeNull()
    expect(state().requests.explorerReveal).toBeUndefined()
  })

  it('ignores a file outside the root', async () => {
    activate('/other/a.ts')
    await flush()
    expect(state().explorerSelected).toBeNull()
    expect(state().requests.explorerReveal).toBeUndefined()
  })

  it('does not open the sidebar', async () => {
    useStore.setState({ sidebarVisible: false })
    activate('/r/src/a.ts')
    await flush()
    expect(state().sidebarVisible).toBe(false)
  })

  it('a slow reveal does not select a file that is no longer active', async () => {
    const slow = deferred<DirEntry[]>()
    readDir.mockImplementation((dir) => (dir === '/r/slow' ? slow.promise : Promise.resolve([])))
    activate('/r/slow/a.ts')
    activate('/r/b.ts')
    await flush()
    slow.resolve([])
    await flush()
    expect(state().explorerSelected).toBe('/r/b.ts')
  })

  it('a slow reveal of A does not request a reveal over the one of B', async () => {
    const slow = deferred<DirEntry[]>()
    readDir.mockImplementation((dir) => (dir === '/r/slow' ? slow.promise : Promise.resolve([])))
    activate('/r/slow/a.ts')
    activate('/r/b.ts')
    await flush()
    slow.resolve([])
    await flush()
    expect(state().requests.explorerReveal?.payload).toEqual({ path: '/r/b.ts' })
  })

  it('does not rewrite expanded for folders already open and loaded', async () => {
    useStore.setState({ expanded: { '/r': true, '/r/src': true }, dirs: { '/r': [], '/r/src': [] } })
    const before = state().expanded
    activate('/r/src/a.ts')
    await flush()
    expect(state().expanded).toBe(before)
  })

  it('stops reacting after the scope is stopped', async () => {
    stop()
    activate('/r/src/a.ts')
    await flush()
    expect(state().explorerSelected).toBeNull()
  })
})
