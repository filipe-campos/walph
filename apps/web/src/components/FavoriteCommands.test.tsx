import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ClaudeFavoriteCommand } from '@shared/favoriteCommands'
import type { ClaudeSlashCommand } from '@shared/types'
import { act } from 'react'
import { click, mount, press, settle, typeInto, unmountAll } from '@ui/test/dom'
import { FavoriteCommands } from './FavoriteCommands'
import { UiHostProvider } from './UiHostProvider'
import { loadFavoriteCommands } from '../favoritesActions'
import { RpcError } from '../remote/socket'
import { putEntry } from '../conversationState'
import { conversationKey, set } from '../store'
import { connected, conversation, desktop, installFakeLink, resetStore } from '../test/helpers'

const commands: ClaudeSlashCommand[] = [
  { name: 'review', description: 'Review the code', argumentHint: '', scope: 'project' },
  { name: 'fix', description: 'Fix an issue', argumentHint: '<issue>', scope: 'project' },
  { name: 'ship', description: 'Ship it', argumentHint: '', scope: 'user' }
]
const fav = (name: string): ClaudeFavoriteCommand => ({ name, icon: 'bolt' })

function render(): HTMLElement {
  return mount(
    <UiHostProvider>
      <FavoriteCommands desktopId="d1" workspaceId="w1" conversationId="c1" commands={commands} />
    </UiHostProvider>
  )
}

const names = (host: HTMLElement): string[] =>
  [...host.querySelectorAll('[data-favorite-command]')].map((el) => el.getAttribute('data-favorite-command') ?? '')
const byTestId = (host: HTMLElement, id: string): HTMLElement => {
  const found = host.querySelector<HTMLElement>(`[data-testid="${id}"]`)
  if (!found) throw new Error(`no element ${id}`)
  return found
}

beforeEach(() => {
  resetStore()
  connected(desktop('d1'))
  set({ link: 'open' })
  putEntry(conversationKey('d1', 'w1', 'c1'), {
    status: 'ready',
    conversation: conversation('c1'),
    hasMore: false,
    loadingMore: false,
    stale: false,
    failure: null
  })
})
afterEach(() => {
  unmountAll()
  resetStore()
})

describe('FavoriteCommands', () => {
  it('shows the favorites of the workspace and runs one with a tap', async () => {
    const link = installFakeLink({ favoriteCommands: () => [fav('review'), fav('ship')], send: () => 'u' })
    const host = render()
    await settle()
    expect(names(host)).toEqual(['review', 'ship'])
    click(host.querySelector('[data-favorite-command="review"] button')!)
    await settle()
    expect(link.argsOf('send')).toEqual([['w1', 'c1', { text: '/review', images: [] }]])
  })

  it('asks for the arguments of a command that expects them', async () => {
    const link = installFakeLink({ favoriteCommands: () => [fav('fix')], send: () => 'u' })
    const host = render()
    await settle()
    click(host.querySelector('[data-favorite-command="fix"] button')!)
    expect(link.argsOf('send')).toHaveLength(0)
    typeInto(document.querySelector<HTMLTextAreaElement>('[data-testid="command-args-input"]')!, ' 42 ')
    click(document.querySelector('[data-testid="command-args-send"]')!)
    await settle()
    expect(link.argsOf('send')).toEqual([['w1', 'c1', { text: '/fix 42', images: [] }]])
  })

  it('hints how to start when there are no favorites, and has nothing to edit', async () => {
    installFakeLink({ favoriteCommands: () => [] })
    const host = render()
    await settle()
    expect(host.querySelector('.claude-favs-hint')).not.toBeNull()
    expect(host.querySelector('[data-testid="favorites-edit"]')).toBeNull()
  })

  it('pins a command from the "+" panel and shows the list the desktop saved', async () => {
    const link = installFakeLink({
      favoriteCommands: () => [fav('review')],
      setFavoriteCommands: (_ws: unknown, list: unknown) => list,
      commands: () => commands
    })
    const host = render()
    await settle()
    click(byTestId(host, 'claude-favorite-add'))
    await settle()
    click(host.querySelector('[data-command="ship"]')!)
    click(host.querySelector('[data-icon="rocket"]')!)
    click([...host.querySelectorAll('button')].find((b) => b.textContent === 'Adicionar')!)
    await settle()
    expect(link.argsOf('setFavoriteCommands')).toEqual([['w1', [fav('review'), { name: 'ship', icon: 'rocket' }]]])
    expect(names(host)).toEqual(['review', 'ship'])
    expect(host.querySelector('.claude-favpop')).toBeNull()
  })

  it('closes the "+" panel with Escape and gives the focus back to the button', async () => {
    installFakeLink({ favoriteCommands: () => [fav('review')], commands: () => commands })
    const host = render()
    await settle()
    const add = byTestId(host, 'claude-favorite-add')
    click(add)
    await settle()
    expect(host.querySelector('.claude-favpop')).not.toBeNull()
    press(host.querySelector('[role="searchbox"]')!, 'Escape')
    expect(host.querySelector('.claude-favpop')).toBeNull()
    expect(document.activeElement).toBe(add)
  })

  it('edits the list: moves and removes, each saved on the desktop', async () => {
    let desktopList = [fav('review'), fav('fix'), fav('ship')]
    const link = installFakeLink({
      favoriteCommands: () => desktopList,
      setFavoriteCommands: (_ws: unknown, list: unknown) => (desktopList = list as ClaudeFavoriteCommand[])
    })
    const host = render()
    await settle()
    click(byTestId(host, 'favorites-edit'))
    // At the edges the move does not exist, but the button keeps the focus (it is not `disabled`).
    expect(byTestId(host, 'favorite-earlier-review').getAttribute('aria-disabled')).toBe('true')
    expect(byTestId(host, 'favorite-later-ship').getAttribute('aria-disabled')).toBe('true')
    click(byTestId(host, 'favorite-earlier-review'))
    click(byTestId(host, 'favorite-later-ship'))
    await settle()
    expect(link.argsOf('setFavoriteCommands')).toHaveLength(0)
    click(byTestId(host, 'favorite-later-review'))
    await settle()
    expect(names(host)).toEqual(['fix', 'review', 'ship'])
    click(byTestId(host, 'favorite-earlier-ship'))
    await settle()
    expect(names(host)).toEqual(['fix', 'ship', 'review'])
    click(byTestId(host, 'favorite-remove-fix'))
    await settle()
    expect(names(host)).toEqual(['ship', 'review'])
    expect(
      link.argsOf('setFavoriteCommands').map((args) => (args[1] as ClaudeFavoriteCommand[]).map((f) => f.name))
    ).toEqual([
      ['fix', 'review', 'ship'],
      ['fix', 'ship', 'review'],
      ['ship', 'review']
    ])
    click(byTestId(host, 'favorites-edit'))
    expect(host.querySelector('[data-testid="claude-favorite-add"]')).not.toBeNull()
  })

  it('goes back to the strip, with the focus on a control, when the last favorite is removed in edit mode', async () => {
    let desktopList = [fav('review')]
    installFakeLink({
      favoriteCommands: () => desktopList,
      setFavoriteCommands: (_ws: unknown, list: unknown) => (desktopList = list as ClaudeFavoriteCommand[])
    })
    const host = render()
    document.body.append(host)
    await settle()
    click(byTestId(host, 'favorites-edit'))
    const remove = byTestId(host, 'favorite-remove-review')
    act(() => remove.focus())
    click(remove)
    await settle()
    expect(names(host)).toEqual([])
    expect(host.querySelector('.web-fav-rows')).toBeNull()
    expect(host.querySelector('.claude-favs-hint')).not.toBeNull()
    expect(document.activeElement).toBe(byTestId(host, 'claude-favorite-add'))
    expect(host.querySelector('[data-testid="favorites-edit"]')).toBeNull()
    // Editing does not come back by itself with the next favorite.
    desktopList = [fav('ship')]
    await act(async () => void (await loadFavoriteCommands({ desktopId: 'd1', workspaceId: 'w1' })))
    expect(names(host)).toEqual(['ship'])
    expect(host.querySelector('.web-fav-rows')).toBeNull()
  })

  it('has nothing to edit and nowhere to pin until the computer list was read', async () => {
    installFakeLink({
      favoriteCommands: () => {
        throw new RpcError({ code: 'timeout', message: '' })
      }
    })
    const host = render()
    await settle()
    expect(byTestId(host, 'claude-favorite-add').hasAttribute('disabled')).toBe(true)
  })

  it('does not edit while the computer is offline', async () => {
    installFakeLink({ favoriteCommands: () => [fav('review')] })
    const host = render()
    await settle()
    set({ desktops: [desktop('d1', false)] })
    await settle()
    expect(byTestId(host, 'favorites-edit').hasAttribute('disabled')).toBe(true)
    expect(byTestId(host, 'claude-favorite-add').hasAttribute('disabled')).toBe(true)
  })
})
