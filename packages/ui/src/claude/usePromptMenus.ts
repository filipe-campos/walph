import { useMemo, useState } from 'react'
import type { ClaudeSlashCommand } from '@shared/types'
import { useAsync } from '../components/useAsync'
import { useT } from '../host'
import { activeMention, mentionCandidates } from './lib/claudeMentions'
import {
  activeSlash,
  filterSlash,
  groupSlash,
  promptSegments,
  slashMenuApplies,
  withLocalCommands
} from './lib/claudePrompt'
import type { Menu } from './PromptMenu'

const MENU_LIMIT = 8
const SLASH_LIMIT = 50

/** Files and folders (with a trailing `/`) of the project, for the `@` menu. */
export interface MentionFiles {
  files: readonly string[]
  folders: readonly string[]
}

/**
 * `@` (files) and `/` (commands) menus of a prompt box: what is under the cursor, the lists and the `Menu` to show.
 * `loadCommands` rereads the `/` list on every open (new command files show up without a restart); `loadFiles` is only
 * called when the `@` popup opens (`null` = there is no folder). Both must keep their identity: the lists are keyed by
 * them. `customHint` = tell the person how to add command files when there are none (a desktop thing to do).
 */
export function usePromptMenus({
  commands,
  text,
  caret,
  loadCommands,
  loadFiles,
  customHint = true
}: {
  commands: readonly ClaudeSlashCommand[]
  text: string
  caret: number
  loadCommands: () => Promise<ClaudeSlashCommand[] | null>
  loadFiles: (() => Promise<MentionFiles>) | null
  customHint?: boolean
}) {
  const t = useT()
  // Esc closes the menu until the text changes.
  const [dismissedFor, setDismissedFor] = useState<string | null>(null)

  const mention = useMemo(() => activeMention(text, caret), [text, caret])
  const rawSlash = useMemo(() => (mention ? null : activeSlash(text, caret)), [mention, text, caret])
  const mentionOpen = mention !== null
  const slashOpen = rawSlash !== null

  const fetched = useAsync(loadCommands, [slashOpen, loadCommands, commands], {
    enabled: slashOpen,
    keepPrevious: true
  }).value
  const localDescriptions = t.claude.prompt.localCommands
  const allCommands = useMemo(
    () => withLocalCommands(fetched ?? commands, localDescriptions),
    [fetched, commands, localDescriptions]
  )
  const hasCustom = useMemo(
    () => !customHint || allCommands.some((c) => c.scope !== 'builtin'),
    [allCommands, customHint]
  )
  const segments = useMemo(() => promptSegments(text, allCommands), [text, allCommands])
  // In the middle of the text it only counts if the token looks like a command (paths like `/tmp` stay as text).
  const slashToken = rawSlash && slashMenuApplies(rawSlash, allCommands) ? rawSlash : null
  const slash = slashToken?.query ?? null

  const files = useAsync(() => loadFiles?.() ?? Promise.resolve(null), [mentionOpen, loadFiles], {
    enabled: mentionOpen && loadFiles !== null,
    keepPrevious: true
  }).value

  const menu: Menu | null = useMemo(() => {
    if (dismissedFor === text) return null
    if (mention && files)
      return {
        kind: 'mention',
        mention,
        items: mentionCandidates(files.files, files.folders, mention.query, MENU_LIMIT)
      }
    if (slash !== null) {
      const groups = groupSlash(filterSlash(allCommands, slash, Infinity), SLASH_LIMIT)
      return {
        kind: 'slash',
        items: groups.flatMap((g) => g.items),
        groups,
        hasCustom
      }
    }
    return null
  }, [dismissedFor, text, mention, files, slash, allCommands, hasCustom])

  return {
    menu,
    slashToken,
    allCommands,
    segments,
    menuKey: mention?.query ?? slash ?? '',
    dismissMenu: () => setDismissedFor(text)
  }
}
