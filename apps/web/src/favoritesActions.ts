// The favorite commands of a workspace (the icon strip above the prompt), shared with the desktop panel: the list lives
// on the computer, so every edit is sent whole and the list it saves is the one shown.
import type { ClaudeFavoriteCommand } from '@shared/favoriteCommands'
import { addFavorite, moveFavorite, removeFavorite } from '@ui/claude/lib/claudeFavorites'
import { attempt } from './attempt'
import { rpc } from './link'
import { set, workspaceKey, type ConversationScope, type State } from './store'

const NO_FAVORITES: readonly ClaudeFavoriteCommand[] = []

export const selectFavorites =
  (scope: ConversationScope) =>
  (s: State): readonly ClaudeFavoriteCommand[] =>
    s.favoriteCommands[workspaceKey(scope.desktopId, scope.workspaceId)] ?? NO_FAVORITES

/** Has the list been read from the computer? Until then an edit has nothing to start from. */
export const selectFavoritesLoaded =
  (scope: ConversationScope) =>
  (s: State): boolean =>
    s.favoriteCommands[workspaceKey(scope.desktopId, scope.workspaceId)] !== undefined

function put(scope: ConversationScope, list: readonly ClaudeFavoriteCommand[]): void {
  const key = workspaceKey(scope.desktopId, scope.workspaceId)
  set((s) => ({ favoriteCommands: { ...s.favoriteCommands, [key]: list } }))
}

export async function loadFavoriteCommands(scope: ConversationScope): Promise<void> {
  const list = await attempt(() => rpc(scope.desktopId).favoriteCommands(scope.workspaceId), { quiet: true })
  if (list) put(scope, list)
}

/**
 * Edits are queued, and each one starts from the list the computer has right then (not the copy shown here, which may
 * be stale or never have been read): saving a stale list would wipe what another client changed.
 */
const chains = new Map<string, Promise<unknown>>()

function change(
  scope: ConversationScope,
  edit: (list: readonly ClaudeFavoriteCommand[]) => ClaudeFavoriteCommand[]
): Promise<void> {
  const key = workspaceKey(scope.desktopId, scope.workspaceId)
  const run = async (): Promise<void> => {
    await attempt(async () => {
      const api = rpc(scope.desktopId)
      const current = await api.favoriteCommands(scope.workspaceId)
      put(scope, await api.setFavoriteCommands(scope.workspaceId, edit(current)))
    })
  }
  const next = (chains.get(key) ?? Promise.resolve()).then(run, run)
  chains.set(key, next)
  return next
}

export const addFavoriteCommand = (scope: ConversationScope, command: ClaudeFavoriteCommand): Promise<void> =>
  change(scope, (list) => addFavorite(list, command))

export const removeFavoriteCommand = (scope: ConversationScope, name: string): Promise<void> =>
  change(scope, (list) => removeFavorite(list, name))

export const moveFavoriteCommand = (scope: ConversationScope, name: string, to: number): Promise<void> =>
  change(scope, (list) => moveFavorite(list, name, to))
