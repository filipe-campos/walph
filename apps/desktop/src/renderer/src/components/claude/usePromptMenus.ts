import { useCallback, useMemo } from 'react'
import type { ClaudeSlashCommand } from '@shared/types'
import { usePromptMenus as useSharedPromptMenus } from '@ui/claude/usePromptMenus'
import { loadSlashCommands } from '../../claudePromptActions'
import { loadProjectFiles } from '../../projectFiles'

/** The shared menus over this window's command list and the folder's files (main caches the list). */
export function usePromptMenus({
  conversationId,
  commands,
  root,
  text,
  caret
}: {
  conversationId: string
  commands: ClaudeSlashCommand[]
  root: string | null
  text: string
  caret: number
}) {
  const loadCommands = useCallback(() => loadSlashCommands(conversationId), [conversationId])
  const loadFiles = useMemo(() => (root ? () => loadProjectFiles(root) : null), [root])
  return useSharedPromptMenus({ commands, text, caret, loadCommands, loadFiles })
}
