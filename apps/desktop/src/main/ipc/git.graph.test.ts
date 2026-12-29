import { rmSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { fakeWebContents } from '../testing/fakeIpc'
import { git as g, makeTempRepo, useGitTestEnv } from '../testing/gitRepo'
import { writeFileAtomicSync } from '../fs/atomicWrite'
import { join } from 'node:path'

const harness = await vi.hoisted(async () => (await import('../testing/fakeIpc')).createIpcHarness())
let windowRoot = ''

vi.mock('electron', () => ({
  ...harness.electronMock,
  dialog: { showOpenDialog: vi.fn() },
  shell: { trashItem: vi.fn() }
}))
vi.mock('../window/windows', () => ({ getWindowRoot: () => windowRoot, windowOf: () => ({}) }))

vi.mock('../window/hiddenMode', () => ({ hiddenWindows: true }))

afterAll(useGitTestEnv())

const call = (channel: string, ...args: unknown[]): Promise<unknown> =>
  harness.invoke(channel, fakeWebContents(), ...args)

interface Page {
  commits: { hash: string; subject: string; parents: string[]; refs: { kind: string; name: string }[] }[]
  hasMore: boolean
}

function commitFile(dir: string, file: string, content: string, message: string): string {
  writeFileAtomicSync(join(dir, file), content)
  g(dir, 'add', '-A')
  g(dir, 'commit', '-q', '-m', message)
  return g(dir, 'rev-parse', 'HEAD').trim()
}

describe('git graph handlers', () => {
  let dir: string
  let onMain: string
  let onFeat: string

  beforeAll(async () => {
    dir = makeTempRepo({ 'a.txt': 'a\n' }, { message: 'init' })
    windowRoot = dir
    g(dir, 'switch', '-q', '-c', 'feat')
    onFeat = commitFile(dir, 'b.txt', 'b\n', 'feat commit')
    g(dir, 'tag', 'v1')
    g(dir, 'switch', '-q', '-')
    onMain = commitFile(dir, 'c.txt', 'c\n', 'main commit')
    const { registerGitHandlers } = await import('./git')
    registerGitHandlers()
  })

  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  it('graphLog lists every branch with its refs and paginates', async () => {
    const page = (await call('git:graphLog', dir, 0, 10)) as Page
    expect(page.hasMore).toBe(false)
    expect(page.commits.map((c) => c.subject).sort()).toEqual(['feat commit', 'init', 'main commit'])
    const feat = page.commits.find((c) => c.hash === onFeat)
    expect(feat?.refs).toEqual(
      expect.arrayContaining([
        { kind: 'branch', name: 'feat' },
        { kind: 'tag', name: 'v1' }
      ])
    )
    const main = page.commits.find((c) => c.hash === onMain)
    expect(main?.refs.map((r) => r.kind)).toEqual(['head', 'branch'])

    const first = (await call('git:graphLog', dir, 0, 2)) as Page
    expect(first.commits).toHaveLength(2)
    expect(first.hasMore).toBe(true)
    const rest = (await call('git:graphLog', dir, 2, 2)) as Page
    expect(rest.commits).toHaveLength(1)
    expect(rest.hasMore).toBe(false)
  })

  it('graphLog validates the pagination and an empty repository gives an empty page', async () => {
    await expect(call('git:graphLog', dir, -1, 10)).rejects.toThrow()
    await expect(call('git:graphLog', dir, 0, 501)).rejects.toThrow()
    const empty = makeTempRepo()
    windowRoot = empty
    try {
      expect(await call('git:graphLog', empty, 0, 10)).toEqual({ commits: [], hasMore: false })
    } finally {
      windowRoot = dir
      rmSync(empty, { recursive: true, force: true })
    }
  })

  it('rejects invalid hashes before running git', async () => {
    for (const channel of ['git:cherryPick', 'git:revert', 'git:checkoutDetached']) {
      await expect(call(channel, dir, '--abort')).rejects.toThrow(/Commit inválido/)
      await expect(call(channel, dir, 'zzzz')).rejects.toThrow(/Commit inválido/)
    }
    await expect(call('git:createBranch', dir, 'x', '--oops')).rejects.toThrow(/Commit inválido/)
  })

  it('checkoutDetached, createBranch at a start point and back', async () => {
    await call('git:checkoutDetached', dir, onFeat)
    expect(g(dir, 'rev-parse', 'HEAD').trim()).toBe(onFeat)
    expect(g(dir, 'branch', '--show-current').trim()).toBe('')
    await call('git:createBranch', dir, 'from-feat', onFeat.slice(0, 8))
    expect(g(dir, 'branch', '--show-current').trim()).toBe('from-feat')
    await call('git:createBranch', dir, 'plain')
    expect(g(dir, 'rev-parse', 'HEAD').trim()).toBe(onFeat)
    g(dir, 'switch', '-q', 'main')
  })

  it('cherryPick applies the commit and revert undoes it', async () => {
    await call('git:cherryPick', dir, onFeat)
    expect(g(dir, 'log', '-1', '--format=%s').trim()).toBe('feat commit')
    await call('git:revert', dir, 'HEAD'.replace('HEAD', g(dir, 'rev-parse', 'HEAD').trim()))
    expect(g(dir, 'log', '-1', '--format=%s').trim()).toMatch(/^Revert "feat commit"/)
    g(dir, 'reset', '-q', '--hard', onMain)
  })

  it('a cherry-pick conflict leaves the operation for the banner and reports it', async () => {
    const base = g(dir, 'rev-parse', 'HEAD').trim()
    g(dir, 'switch', '-q', '-c', 'left')
    commitFile(dir, 'x.txt', 'left\n', 'left')
    g(dir, 'switch', '-q', '-c', 'right', base)
    commitFile(dir, 'x.txt', 'right\n', 'right')
    const left = g(dir, 'rev-parse', 'left').trim()
    await expect(call('git:cherryPick', dir, left)).rejects.toThrow(/Conflitos ao aplicar o cherry-pick/)
    const status = (await call('git:status', dir)) as { operation?: string }
    expect(status.operation).toBe('cherryPick')
    await call('git:abortOperation', dir)
    g(dir, 'switch', '-q', 'main')
  })

  it('cherryPick of a commit already in HEAD leaves the repository clean and says so', async () => {
    const head = g(dir, 'rev-parse', 'HEAD').trim()
    await expect(call('git:cherryPick', dir, head)).rejects.toThrow(/já estão na branch atual/)
    expect(g(dir, 'status', '--porcelain').trim()).toBe('')
    expect(g(dir, 'rev-parse', 'HEAD').trim()).toBe(head)
    const status = (await call('git:status', dir)) as { operation?: string }
    expect(status.operation).toBeUndefined()
  })

  it('an unknown commit gives the translated not-found error', async () => {
    const unknown = 'deadbeef'.repeat(5)
    await expect(call('git:checkoutDetached', dir, unknown)).rejects.toThrow(/Commit não encontrado/)
    await expect(call('git:createBranch', dir, 'nope', unknown)).rejects.toThrow(/Commit não encontrado/)
    await expect(call('git:cherryPick', dir, unknown)).rejects.toThrow(/Commit não encontrado/)
  })

  it('graphLog ignores notes refs', async () => {
    g(dir, 'notes', 'add', '-m', 'a note', 'HEAD')
    const page = (await call('git:graphLog', dir, 0, 50)) as Page
    expect(page.commits.map((c) => c.subject)).not.toContain("Notes added by 'git notes add'")
    g(dir, 'notes', 'remove', 'HEAD')
  })

  it('local changes that block a detached checkout give the overwrite error', async () => {
    writeFileAtomicSync(join(dir, 'b.txt'), 'dirty\n')
    g(dir, 'add', 'b.txt')
    await expect(call('git:checkoutDetached', dir, onFeat)).rejects.toThrow(/alterações locais/)
  })
})
