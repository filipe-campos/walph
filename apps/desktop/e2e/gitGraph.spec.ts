import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { expect, test, type Launch } from './fixtures'
import { git, sendCommand as sendAppCommand } from './helpers'

let app: ElectronApplication
let page: Page

const sendCommand = (id: string): Promise<void> => sendAppCommand(app, page, id)
const rowOf = (subject: string): Locator => page.locator('.graph-row', { hasText: subject })

/** main (initial, main work, merge) with `feature` merged in, and `target` parked on the initial commit. */
function graphRepo(makeRepo: (files: Record<string, string>) => string): string {
  const repo = makeRepo({ 'README.md': 'hello\n' })
  const commit = (file: string, subject: string): void => {
    writeFileSync(join(repo, file), `${subject}\n`)
    git(repo, 'add', file)
    git(repo, 'commit', '-q', '-m', subject)
  }
  git(repo, 'switch', '-q', '-c', 'feature')
  commit('f.txt', 'feature work')
  git(repo, 'switch', '-q', 'main')
  commit('m.txt', 'main work')
  git(repo, 'merge', '-q', '--no-ff', 'feature', '-m', 'merge feature')
  git(repo, 'branch', 'target', 'main~2')
  git(repo, 'switch', '-q', 'target')
  return repo
}

async function open(launch: Launch, repo: string): Promise<void> {
  ;({ app, page } = await launch({ folders: [repo] }))
  await expect(page.locator('.tree .tree-row').first()).toBeVisible()
  await expect(page.locator('.status-bar button[title^="Mudar de branch…"]')).toBeVisible()
}

/** The native popup cannot be automated: main starts answering with the item that has this label. */
async function stubGraphMenu(label: string): Promise<void> {
  await app.evaluate(({ Menu }, wanted) => {
    Menu.prototype.popup = function (options) {
      this.items.find((item) => item.label === wanted)?.click()
      options?.callback?.()
    }
  }, label)
}

test.describe('git graph', () => {
  test('opens from the command and shows every branch with its ref badges', async ({ launch, makeRepo }) => {
    await open(launch, graphRepo(makeRepo))

    await sendCommand('git.showGraph')

    await expect(page.locator('.tab', { hasText: 'Grafo do Git' })).toBeVisible()
    await expect(page.locator('.graph-row')).toHaveCount(4)
    await expect(rowOf('merge feature').locator('.graph-ref-branch', { hasText: /^main$/ })).toBeVisible()
    await expect(rowOf('feature work').locator('.graph-ref-branch', { hasText: /^feature$/ })).toBeVisible()
    await expect(rowOf('initial').locator('.graph-ref-head')).toBeVisible()
    await expect(rowOf('initial').locator('.graph-ref-branch', { hasText: /^target$/ })).toBeVisible()
    // The merge has two parents: its row draws a line toward each one.
    await expect(rowOf('merge feature').locator('.graph-svg .graph-lane')).not.toHaveCount(0)
  })

  test('a second command focuses the same tab instead of opening another', async ({ launch, makeRepo }) => {
    await open(launch, graphRepo(makeRepo))
    await sendCommand('git.showGraph')
    await expect(page.locator('.graph-row')).toHaveCount(4)

    await sendCommand('git.showGraph')

    await expect(page.locator('.tab', { hasText: 'Grafo do Git' })).toHaveCount(1)
  })

  test('selecting a commit shows its details and a file opens its diff', async ({ launch, makeRepo }) => {
    await open(launch, graphRepo(makeRepo))
    await sendCommand('git.showGraph')

    await rowOf('feature work').click()

    const details = page.locator('.graph-details')
    await expect(details).toContainText('feature work')
    await expect(details.locator('.graph-file', { hasText: 'f.txt' })).toBeVisible()

    await details.locator('.graph-file', { hasText: 'f.txt' }).click()
    await expect(page.locator('.diff-editor')).toBeVisible()
  })

  test('arrow keys move the selection and Enter opens the details', async ({ launch, makeRepo }) => {
    await open(launch, graphRepo(makeRepo))
    await sendCommand('git.showGraph')
    await expect(page.locator('.graph-row')).toHaveCount(4)

    await page.locator('.graph-list').focus()
    await page.keyboard.press('ArrowDown')
    await expect(page.locator('.graph-row.selected')).toContainText('merge feature')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')

    await expect(page.locator('.graph-row.selected')).toHaveCount(1)
    await expect(page.locator('.graph-details')).toBeVisible()
  })

  test('cherry-pick from the context menu applies the commit on HEAD and the graph follows', async ({
    launch,
    makeRepo
  }) => {
    const repo = graphRepo(makeRepo)
    await open(launch, repo)
    await sendCommand('git.showGraph')
    await expect(page.locator('.graph-row')).toHaveCount(4)
    await stubGraphMenu('Cherry-pick')

    await rowOf('feature work').click({ button: 'right' })

    await expect.poll(() => git(repo, 'log', '-1', '--format=%s').trim()).toBe('feature work')
    expect(existsSync(join(repo, 'f.txt'))).toBe(true)
    await expect(page.locator('.graph-row')).toHaveCount(5)
    await expect(page.locator('.graph-row').first().locator('.graph-ref-head')).toBeVisible()
  })

  test('a conflicting cherry-pick leaves the operation banner and reports the conflict', async ({
    launch,
    makeRepo
  }) => {
    const repo = graphRepo(makeRepo)
    writeFileSync(join(repo, 'f.txt'), 'other content\n')
    git(repo, 'add', 'f.txt')
    git(repo, 'commit', '-q', '-m', 'target change')
    await open(launch, repo)
    await sendCommand('git.showGraph')
    await expect(page.locator('.graph-row')).toHaveCount(5)
    await stubGraphMenu('Cherry-pick')

    await rowOf('feature work').click({ button: 'right' })

    await sendCommand('view.git')
    await expect(page.locator('.git-operation-banner')).toBeVisible()
  })

  test('copy hash confirms with a notification', async ({ launch, makeRepo }) => {
    const repo = graphRepo(makeRepo)
    await open(launch, repo)
    await sendCommand('git.showGraph')
    await expect(page.locator('.graph-row')).toHaveCount(4)
    await stubGraphMenu('Copiar hash')

    await rowOf('feature work').click({ button: 'right' })

    const hash = git(repo, 'rev-parse', 'feature').trim()
    await expect(page.locator('.toast', { hasText: 'Hash copiado' })).toBeVisible()
    await expect(page.locator('.graph-row.selected')).toContainText(hash.slice(0, 7))
  })
})
