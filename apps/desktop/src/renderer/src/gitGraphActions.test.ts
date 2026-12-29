import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GitApi, GitGraphCommit, GitGraphPage } from '@shared/types'
import { deferred } from '@ui/test/deferred'
import { installFakeApi } from './test/fakeApi'
import { gitStatus } from './test/gitFixtures'
import { fileTab } from './test/tabFixtures'

const graphLog = vi.fn<GitApi['graphLog']>()
installFakeApi({ git: { graphLog } })

const { useStore } = await import('./store')
const { resetStore } = await import('./test/resetStore')
const { loadGitGraph, openGitGraph, revealCommitInGraph, startGitGraphReactions } = await import('./gitGraphActions')
const { closeTabs } = await import('./tabActions')

const state = () => useStore.getState()
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

const commit = (hash: string, parents: string[] = []): GitGraphCommit => ({
  hash,
  shortHash: hash.slice(0, 7),
  author: 'a',
  email: 'a@x',
  date: 0,
  subject: hash,
  parents,
  refs: []
})
const page = (hashes: string[], hasMore = false): GitGraphPage => ({ commits: hashes.map((h) => commit(h)), hasMore })

let stop: () => void

beforeEach(() => {
  resetStore()
  graphLog.mockReset()
  useStore.setState({ root: '/r', git: gitStatus({ isRepo: true }) })
  stop = startGitGraphReactions()
})

afterEach(() => {
  stop()
  const tab = state().tabs.find((t) => t.kind === 'gitGraph')
  if (tab) void closeTabs([tab.id])
})

describe('failed page load', () => {
  it('marks the graph failed and clears it on the next load', async () => {
    graphLog.mockRejectedValueOnce(new Error('boom'))
    await loadGitGraph()
    expect(state().gitGraph).toMatchObject({ failed: true, loading: false })
    expect(state().toasts).toHaveLength(1)

    const retry = deferred<GitGraphPage>()
    graphLog.mockReturnValueOnce(retry.promise)
    const run = loadGitGraph()
    expect(state().gitGraph?.failed).toBe(false)
    retry.resolve(page(['a']))
    await run
    expect(state().gitGraph).toMatchObject({ failed: false, loading: false })
    expect(state().gitGraph?.commits).toHaveLength(1)
  })
})

describe('revealCommitInGraph', () => {
  it('waits for the first load already in flight', async () => {
    const first = deferred<GitGraphPage>()
    graphLog.mockReturnValueOnce(first.promise)
    void loadGitGraph()
    const reveal = revealCommitInGraph('b')
    first.resolve(page(['a', 'b']))
    await reveal
    expect(state().gitGraph?.selected).toBe('b')
    expect(state().requests.graphReveal?.payload).toEqual({ hash: 'b' })
    expect(state().toasts).toHaveLength(0)
    expect(graphLog).toHaveBeenCalledTimes(1)
  })

  it('stops when a page fails', async () => {
    graphLog.mockResolvedValueOnce(page(['a'], true)).mockRejectedValueOnce(new Error('boom'))
    await revealCommitInGraph('z')
    expect(graphLog).toHaveBeenCalledTimes(2)
    expect(state().gitGraph?.failed).toBe(true)
    expect(state().requests.graphReveal).toBeUndefined()
  })

  it('stops when a page does not grow the graph', async () => {
    graphLog.mockResolvedValueOnce(page(['a'], true)).mockResolvedValue(page([], true))
    await revealCommitInGraph('z')
    expect(graphLog).toHaveBeenCalledTimes(2)
  })

  it('the latest reveal wins', async () => {
    const first = deferred<GitGraphPage>()
    graphLog.mockReturnValueOnce(first.promise)
    const one = revealCommitInGraph('a')
    const two = revealCommitInGraph('b')
    first.resolve(page(['a', 'b']))
    await Promise.all([one, two])
    expect(state().gitGraph?.selected).toBe('b')
    expect(state().requests.graphReveal?.payload).toEqual({ hash: 'b' })
  })
})

describe('graph tab reactions', () => {
  it('resyncs a stale graph when the tab is shown again', async () => {
    graphLog.mockResolvedValueOnce(page(['a']))
    await openGitGraph()
    const graphTab = state().tabs.find((t) => t.kind === 'gitGraph')
    expect(graphTab).toBeDefined()
    const other = fileTab({ id: 'f', path: '/r/a.ts' })
    useStore.setState((s) => ({ tabs: [...s.tabs, other] }))
    const group = state().editorGroups[0]
    useStore.setState((s) => ({
      editorGroups: s.editorGroups.map((g) =>
        g.id === group?.id ? { ...g, tabIds: [...g.tabIds, 'f'], activeTabId: 'f' } : g
      )
    }))
    graphLog.mockResolvedValueOnce(page(['n', 'a']))
    useStore.setState((s) => ({
      editorGroups: s.editorGroups.map((g) => (g.id === group?.id ? { ...g, activeTabId: graphTab?.id ?? null } : g))
    }))
    await flush()
    expect(state().gitGraph?.commits.map((c) => c.hash)).toEqual(['n', 'a'])
  })

  it('drops the graph data when the tab closes', async () => {
    graphLog.mockResolvedValueOnce(page(['a']))
    await openGitGraph()
    const graphTab = state().tabs.find((t) => t.kind === 'gitGraph')
    await closeTabs([graphTab?.id ?? ''])
    await flush()
    expect(state().gitGraph).toBeNull()
  })
})
