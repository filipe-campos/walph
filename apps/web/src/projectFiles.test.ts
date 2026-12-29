import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearProjectFiles, loadProjectFiles, PROJECT_FILES_TTL_MS } from './projectFiles'
import { RpcError } from './remote/socket'
import { installFakeLink, resetStore } from './test/helpers'

const scope = { desktopId: 'd1', workspaceId: 'w1' }

beforeEach(resetStore)
afterEach(resetStore)

describe('loadProjectFiles', () => {
  it('reads the list once per workspace and derives the folders', async () => {
    const link = installFakeLink({
      projectFiles: () => ({ files: ['a.ts', 'src/b.ts', 'src/lib/c.ts'], truncated: false })
    })
    const first = await loadProjectFiles(scope)
    const second = await loadProjectFiles(scope)
    expect(first).toBe(second)
    expect(first).toEqual({
      files: ['a.ts', 'src/b.ts', 'src/lib/c.ts'],
      truncated: false,
      folders: ['src/', 'src/lib/']
    })
    expect(link.argsOf('projectFiles')).toEqual([['w1']])
  })

  it('reads again once the list is a few seconds old', async () => {
    vi.useFakeTimers()
    try {
      const link = installFakeLink({ projectFiles: () => ({ files: ['a.ts'], truncated: false }) })
      await loadProjectFiles(scope)
      vi.advanceTimersByTime(PROJECT_FILES_TTL_MS - 1)
      await loadProjectFiles(scope)
      expect(link.argsOf('projectFiles')).toHaveLength(1)
      vi.advanceTimersByTime(2)
      await loadProjectFiles(scope)
      expect(link.argsOf('projectFiles')).toHaveLength(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('forgets the lists of one desktop only', async () => {
    const link = installFakeLink({ projectFiles: () => ({ files: [], truncated: false }) })
    await loadProjectFiles(scope)
    await loadProjectFiles({ desktopId: 'd2', workspaceId: 'w1' })
    clearProjectFiles('d1')
    await loadProjectFiles(scope)
    await loadProjectFiles({ desktopId: 'd2', workspaceId: 'w1' })
    expect(link.calls.map((c) => c.desktopId)).toEqual(['d1', 'd2', 'd1'])
  })

  it('keeps a list per workspace', async () => {
    const link = installFakeLink({ projectFiles: () => ({ files: [], truncated: true }) })
    await loadProjectFiles(scope)
    await loadProjectFiles({ desktopId: 'd1', workspaceId: 'w2' })
    expect(link.argsOf('projectFiles')).toEqual([['w1'], ['w2']])
  })

  it('does not cache a failure: the next call asks again', async () => {
    let fail = true
    const link = installFakeLink({
      projectFiles: () => {
        if (fail) throw new RpcError({ code: 'timeout', message: '' })
        return { files: ['a.ts'], truncated: false }
      }
    })
    await expect(loadProjectFiles(scope)).rejects.toBeInstanceOf(RpcError)
    fail = false
    expect((await loadProjectFiles(scope)).files).toEqual(['a.ts'])
    expect(link.argsOf('projectFiles')).toHaveLength(2)
  })

  it('fails like any call when there is no connection, and forgets lists on request', async () => {
    await expect(loadProjectFiles(scope)).rejects.toMatchObject({ error: { code: 'desktopOffline' } })
    const link = installFakeLink({ projectFiles: () => ({ files: [], truncated: false }) })
    await loadProjectFiles(scope)
    clearProjectFiles()
    await loadProjectFiles(scope)
    expect(link.argsOf('projectFiles')).toHaveLength(2)
  })
})
