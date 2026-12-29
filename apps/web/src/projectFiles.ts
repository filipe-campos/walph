// The files of a workspace for the `@` menu. The list can be large and the menu opens on every `@`, so one read is
// shared for a few seconds (the desktop's own file list does the same); a failure is not cached, and a desktop that
// reconnected is read again (its files may have changed while it was away).
import type { RemoteFileList } from '@shared/remote/types'
import { deriveFolders } from '@ui/claude/lib/claudeMentions'
import { rpc } from './link'
import { workspaceKey, type ConversationScope } from './store'

export interface ProjectFiles extends RemoteFileList {
  /** Folders with a trailing `/`. */
  folders: string[]
}

export const PROJECT_FILES_TTL_MS = 5000

interface Entry {
  at: number
  files: Promise<ProjectFiles>
}

const cache = new Map<string, Entry>()

export function loadProjectFiles(scope: ConversationScope): Promise<ProjectFiles> {
  const key = workspaceKey(scope.desktopId, scope.workspaceId)
  const cached = cache.get(key)
  if (cached && Date.now() - cached.at < PROJECT_FILES_TTL_MS) return cached.files
  // `rpc` throws when there is no connection: inside the chain that is a rejection like any other failure.
  const files = Promise.resolve()
    .then(() => rpc(scope.desktopId).projectFiles(scope.workspaceId))
    .then((list) => ({ ...list, folders: deriveFolders(list.files) }))
  const entry = { at: Date.now(), files }
  cache.set(key, entry)
  files.catch(() => {
    if (cache.get(key) === entry) cache.delete(key)
  })
  return files
}

/** Forgets the lists of a desktop (it reconnected), or all of them (tests). */
export function clearProjectFiles(desktopId?: string): void {
  if (desktopId === undefined) return cache.clear()
  const prefix = `${encodeURIComponent(desktopId)}/`
  for (const key of cache.keys()) if (key.startsWith(prefix)) cache.delete(key)
}
