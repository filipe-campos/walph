// Edits of the favorite commands list: each returns the list to save (the app sends it whole; the computer validates
// it and answers with the saved one).
import type { ClaudeFavoriteCommand } from '@shared/favoriteCommands'

export function addFavorite(
  list: readonly ClaudeFavoriteCommand[],
  command: ClaudeFavoriteCommand
): ClaudeFavoriteCommand[] {
  return list.some((f) => f.name === command.name) ? [...list] : [...list, command]
}

export function removeFavorite(list: readonly ClaudeFavoriteCommand[], name: string): ClaudeFavoriteCommand[] {
  return list.filter((f) => f.name !== name)
}

/** Moves `name` to position `to` (clamped); an unknown name leaves the list as it is. */
export function moveFavorite(
  list: readonly ClaudeFavoriteCommand[],
  name: string,
  to: number
): ClaudeFavoriteCommand[] {
  const from = list.findIndex((f) => f.name === name)
  if (from < 0) return [...list]
  const next = [...list]
  const [item] = next.splice(from, 1)
  if (!item) return [...list]
  next.splice(Math.min(Math.max(to, 0), next.length), 0, item)
  return next
}
