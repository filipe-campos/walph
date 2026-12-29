import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ClaudeFavoriteCommand } from '@shared/favoriteCommands'
import {
  addFavoriteCommand,
  loadFavoriteCommands,
  moveFavoriteCommand,
  removeFavoriteCommand,
  selectFavorites,
  selectFavoritesLoaded
} from './favoritesActions'
import { RpcError } from './remote/socket'
import { get, set } from './store'
import { installFakeLink, resetStore } from './test/helpers'

const scope = { desktopId: 'd1', workspaceId: 'w1' }
const fav = (name: string): ClaudeFavoriteCommand => ({ name, icon: 'bolt' })
const names = (): string[] => selectFavorites(scope)(get()).map((f) => f.name)

beforeEach(() => {
  resetStore()
  set({ boot: 'ready', link: 'open' })
})
afterEach(resetStore)

describe('favorite commands', () => {
  it('reads the list of the workspace', async () => {
    const link = installFakeLink({ favoriteCommands: () => [fav('review')] })
    await loadFavoriteCommands(scope)
    expect(link.argsOf('favoriteCommands')).toEqual([['w1']])
    expect(names()).toEqual(['review'])
  })

  it('keeps what it had, quietly, when the list cannot be read', async () => {
    installFakeLink({
      favoriteCommands: () => {
        throw new RpcError({ code: 'timeout', message: '' })
      }
    })
    await loadFavoriteCommands(scope)
    expect(names()).toEqual([])
    expect(get().toasts).toEqual([])
  })

  it('sends the whole edited list and shows the one the desktop saved', async () => {
    const saved: ClaudeFavoriteCommand[][] = []
    const link = installFakeLink({
      favoriteCommands: () => [fav('a'), fav('b')],
      setFavoriteCommands: (_ws: unknown, list: unknown) => {
        saved.push(list as ClaudeFavoriteCommand[])
        // The desktop validates: it drops what it does not accept.
        return (list as ClaudeFavoriteCommand[]).filter((f) => f.name !== 'bad')
      }
    })
    await loadFavoriteCommands(scope)
    await addFavoriteCommand(scope, fav('c'))
    expect(saved.map((list) => list.map((f) => f.name))).toEqual([['a', 'b', 'c']])
    expect(names()).toEqual(['a', 'b', 'c'])
    await addFavoriteCommand(scope, fav('bad'))
    expect(names()).toEqual(['a', 'b'])
    expect(link.argsOf('setFavoriteCommands')[0]?.[0]).toBe('w1')
  })

  it('starts every edit from the computer list: never from a copy that was not read or went stale', async () => {
    let desktopList = [fav('a'), fav('x')]
    const link = installFakeLink({
      favoriteCommands: () => desktopList,
      setFavoriteCommands: (_ws: unknown, list: unknown) => (desktopList = list as ClaudeFavoriteCommand[])
    })
    // Nothing was read here yet: the add must not wipe what the computer has.
    expect(selectFavoritesLoaded(scope)(get())).toBe(false)
    await addFavoriteCommand(scope, fav('b'))
    expect(desktopList.map((f) => f.name)).toEqual(['a', 'x', 'b'])
    expect(selectFavoritesLoaded(scope)(get())).toBe(true)
    // Another client changed the list since: the edit is applied on top of that.
    desktopList = [fav('a'), fav('y')]
    await removeFavoriteCommand(scope, 'a')
    expect(desktopList.map((f) => f.name)).toEqual(['y'])
    expect(names()).toEqual(['y'])
    expect(link.argsOf('favoriteCommands')).toHaveLength(2)
  })

  it('queues edits: each one starts from the list the previous one saved', async () => {
    let desktopList = [fav('a'), fav('b'), fav('c')]
    installFakeLink({
      favoriteCommands: () => desktopList,
      setFavoriteCommands: (_ws: unknown, list: unknown) => (desktopList = list as ClaudeFavoriteCommand[])
    })
    await loadFavoriteCommands(scope)
    await Promise.all([
      removeFavoriteCommand(scope, 'a'),
      moveFavoriteCommand(scope, 'c', 0),
      addFavoriteCommand(scope, fav('d'))
    ])
    expect(names()).toEqual(['c', 'b', 'd'])
    expect(desktopList.map((f) => f.name)).toEqual(['c', 'b', 'd'])
  })

  it('saves nothing when the computer list cannot be read, and shows why', async () => {
    const link = installFakeLink({
      favoriteCommands: () => {
        throw new RpcError({ code: 'timeout', message: '' })
      },
      setFavoriteCommands: (_ws: unknown, list: unknown) => list
    })
    await addFavoriteCommand(scope, fav('b'))
    expect(link.argsOf('setFavoriteCommands')).toHaveLength(0)
    expect(get().toasts[0]?.tone).toBe('error')
  })

  it('shows the failure and leaves the list as it was', async () => {
    installFakeLink({
      favoriteCommands: () => [fav('a')],
      setFavoriteCommands: () => {
        throw new RpcError({ code: 'user', message: 'Too many favorites' })
      }
    })
    await loadFavoriteCommands(scope)
    await addFavoriteCommand(scope, fav('b'))
    expect(names()).toEqual(['a'])
    expect(get().toasts[0]).toMatchObject({ tone: 'error', text: 'Too many favorites' })
  })
})
