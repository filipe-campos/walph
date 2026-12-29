import { describe, expect, it } from 'vitest'
import type { ClaudeFavoriteCommand } from '@shared/favoriteCommands'
import { addFavorite, moveFavorite, removeFavorite } from './claudeFavorites'

const fav = (name: string): ClaudeFavoriteCommand => ({ name, icon: 'bolt' })
const names = (list: readonly ClaudeFavoriteCommand[]): string[] => list.map((f) => f.name)
const list = [fav('a'), fav('b'), fav('c')]

describe('addFavorite', () => {
  it('appends a new command and ignores one already there', () => {
    expect(names(addFavorite(list, fav('d')))).toEqual(['a', 'b', 'c', 'd'])
    expect(addFavorite(list, { name: 'b', icon: 'bug' })).toEqual(list)
  })
})

describe('removeFavorite', () => {
  it('drops the command by name', () => {
    expect(names(removeFavorite(list, 'b'))).toEqual(['a', 'c'])
    expect(removeFavorite(list, 'zzz')).toEqual(list)
  })
})

describe('moveFavorite', () => {
  it('moves a command to a position', () => {
    expect(names(moveFavorite(list, 'a', 2))).toEqual(['b', 'c', 'a'])
    expect(names(moveFavorite(list, 'c', 0))).toEqual(['c', 'a', 'b'])
  })
  it('clamps the position and leaves an unknown name alone', () => {
    expect(names(moveFavorite(list, 'a', 99))).toEqual(['b', 'c', 'a'])
    expect(names(moveFavorite(list, 'c', -3))).toEqual(['c', 'a', 'b'])
    expect(moveFavorite(list, 'zzz', 1)).toEqual(list)
  })
})
