import type { ClaudeConversation } from '@shared/claude/conversation'
import { formatCost } from '@ui/claude/lib/claudeFormat'
import { accountText } from '@ui/claude/lib/claudeUsage'
import type { MenuEntry } from '@ui/components/MenuList'
import type { useT } from '@ui/host'
import { askLogout, openLogin } from '../accountActions'
import { loadUsage, toggleFavorite } from '../conversationCommands'
import { openMcp } from '../mcpActions'
import { compactSession } from '../promptActions'
import { duplicateSession, exportSession } from '../sessionActions'
import type { ConversationScope } from '../store'

/** What the menu asks of the screen that shows it. */
export interface SessionMenuActions {
  rename: () => void
  close: () => void
  startNew: () => void
  toggleHistory: () => void
}

/**
 * The actions of a session, in the order of the desktop panel's menu: rename, favorite, duplicate, export, compact,
 * cost, plan usage, account, MCP servers, history, a new session and close.
 */
export function sessionMenu(
  t: ReturnType<typeof useT>,
  scope: ConversationScope,
  conversationId: string,
  conversation: ClaudeConversation,
  historyOpen: boolean,
  actions: SessionMenuActions
): MenuEntry[] {
  const m = t.web.conversation.menu
  const p = t.claude.panel
  const account = accountText(conversation.account)
  const hasMessages = conversation.messages.length > 0
  return [
    { id: 'rename', label: m.rename, onSelect: actions.rename },
    {
      id: 'favorite',
      label: conversation.favorite ? m.unfavorite : m.favorite,
      disabled: conversation.sessionId === null,
      onSelect: () => toggleFavorite(scope, conversationId)
    },
    {
      id: 'duplicate',
      label: p.duplicate,
      disabled: !hasMessages,
      onSelect: () => void duplicateSession(scope, conversationId)
    },
    {
      id: 'export',
      label: p.exportConversation,
      disabled: !hasMessages,
      onSelect: () => void exportSession(scope, conversationId)
    },
    {
      id: 'compact',
      label: p.compactContext,
      ...(conversation.context && { hint: `${Math.round(conversation.context.percentage)}%` }),
      disabled: conversation.status !== 'idle',
      onSelect: () => compactSession(scope, conversationId)
    },
    ...(conversation.costUsd > 0
      ? [{ id: 'cost', label: p.sessionCost(formatCost(conversation.costUsd)), disabled: true, onSelect: () => {} }]
      : []),
    {
      id: 'usage',
      label: m.usage,
      separator: true,
      onSelect: () => void loadUsage(scope, conversationId)
    },
    ...(account
      ? [
          { id: 'account', label: p.account(account), disabled: true, onSelect: () => {} },
          { id: 'logout', label: p.logout, onSelect: () => askLogout(scope) }
        ]
      : [{ id: 'login', label: p.login, onSelect: () => openLogin(scope) }]),
    { id: 'mcp', label: p.mcpServers, onSelect: () => openMcp(scope, conversationId) },
    {
      id: 'history',
      label: historyOpen ? p.closeHistory : p.previousConversations,
      onSelect: actions.toggleHistory
    },
    { id: 'new', label: m.newSession, separator: true, onSelect: actions.startNew },
    { id: 'close', label: m.close, danger: true, onSelect: actions.close }
  ]
}
