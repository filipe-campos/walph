import { act } from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { loadMarkdownLibs } from '../lib/markdownLibs'
import { click, settle, unmountAll } from '../test/dom'
import { fakeClaudeHost, fakeUiHost, mountWithHosts } from '../test/hosts'
import type { ClaudeHost } from './claudeHost'
import { ClaudeMarkdown } from './ClaudeMarkdown'
import type { UiHost } from '../host'

const TEXT = 'See `src/a.ts:12` and [docs](https://example.com/x).\n\n```ts\nconst a = 1\n```\n'

beforeAll(async () => {
  await loadMarkdownLibs()
})

afterEach(unmountAll)

async function render(claude: Partial<ClaudeHost> = {}, ui: Partial<UiHost> = {}) {
  const hosts = { claude: fakeClaudeHost({ root: '/work', ...claude }), ui: fakeUiHost(ui) }
  const host = mountWithHosts(<ClaudeMarkdown text={TEXT} />, hosts)
  await settle()
  return { host, ...hosts }
}

describe('ClaudeMarkdown', () => {
  it('opens an external link through the UI host', async () => {
    const { host, ui } = await render()
    click(host.querySelector<HTMLElement>('a[data-href]')!)
    expect(ui.openExternal).toHaveBeenCalledWith('https://example.com/x')
  })

  it('copies a code block through the UI host', async () => {
    const { host, ui } = await render()
    await act(async () => host.querySelector<HTMLElement>('.claude-code-copy')!.click())
    expect(ui.copyText).toHaveBeenCalledWith('const a = 1\n')
  })

  it('does not make a path clickable when the host cannot open files', async () => {
    const { host } = await render()
    expect(host.querySelector('.claude-file-link')).toBeNull()
  })

  it('makes only the external links links when the host cannot open files', async () => {
    const hosts = { claude: fakeClaudeHost({ root: '/work' }), ui: fakeUiHost() }
    const host = mountWithHosts(
      <ClaudeMarkdown text={'[docs](https://example.com/x) and [readme](docs/README.md)'} />,
      hosts
    )
    await settle()
    const [external, file] = [...host.querySelectorAll<HTMLElement>('a[data-href]')]
    expect(external?.getAttribute('role')).toBe('link')
    expect(external?.tabIndex).toBe(0)
    expect(file?.getAttribute('role')).toBeNull()
    expect(file?.hasAttribute('tabindex')).toBe(false)
    expect(file?.classList.contains('claude-link-inert')).toBe(true)
    click(file)
    expect(hosts.ui.openExternal).not.toHaveBeenCalled()
  })

  it('keeps every link a link when the host can open files', async () => {
    const hosts = { claude: fakeClaudeHost({ root: '/work', openPath: vi.fn() }), ui: fakeUiHost() }
    const host = mountWithHosts(<ClaudeMarkdown text={'[readme](docs/README.md)'} />, hosts)
    await settle()
    const link = host.querySelector<HTMLElement>('a[data-href]')!
    expect(link.getAttribute('role')).toBe('link')
    click(link)
    expect(hosts.claude.openPath).toHaveBeenCalledWith('/work/docs/README.md', undefined, undefined)
  })

  it('opens an external link even before the folder is known', async () => {
    const hosts = { claude: fakeClaudeHost({ root: null }), ui: fakeUiHost() }
    const host = mountWithHosts(<ClaudeMarkdown text={'[docs](https://example.com/x)'} />, hosts)
    await settle()
    click(host.querySelector<HTMLElement>('a[data-href]')!)
    expect(hosts.ui.openExternal).toHaveBeenCalledWith('https://example.com/x')
  })

  it('opens a path at its line and column when the host can', async () => {
    const openPath = vi.fn()
    const { host } = await render({ openPath })
    click(host.querySelector<HTMLElement>('code.claude-file-link')!)
    expect(openPath).toHaveBeenCalledWith('/work/src/a.ts', 12, undefined)
  })
})
