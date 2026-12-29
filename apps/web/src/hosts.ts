// What the shared UI (`@ui/*`) asks of the app, answered with the store and the conversation actions.
import { t, type Locale } from '@shared/i18n'
import type { ClaudeConversation } from '@shared/claude/conversation'
import type { ClaudeHost } from '@ui/claude/claudeHost'
import { browserUiHost, type ThemeKind, type UiHost } from '@ui/host'
import { agentTimes, conversationOf } from './conversationState'
import { respondPermission, setEffort, setMode, setModel, stopTask } from './conversationCommands'
import { focusShownPrompt } from './promptBridge'
import { rewindSession } from './sessionActions'
import { conversationKey, get, useStore, type ConversationScope } from './store'
import { notify } from './toasts'

const keyOf = (scope: ConversationScope, id: string): string => conversationKey(scope.desktopId, scope.workspaceId, id)

/** Opens a page in a new tab of this device; only web pages. */
export function openOnDevice(url: string): void {
  if (/^https?:\/\//i.test(url)) window.open(url, '_blank', 'noopener')
}

export function webUiHost(locale: Locale, themeKind: ThemeKind): UiHost {
  const browser = browserUiHost()
  return {
    ...browser,
    locale,
    themeKind,
    copyText: async (text) => {
      const copied = await browser.copyText(text)
      if (!copied) notify(t().common.copyFailed, 'error')
      return copied
    },
    openExternal: openOnDevice
  }
}

function useConversationFieldOf<T>(
  scope: ConversationScope,
  id: string | null,
  pick: (conversation: ClaudeConversation) => T,
  fallback: T
): T {
  return useStore((s) => {
    const conversation = id === null ? undefined : s.conversations[keyOf(scope, id)]?.conversation
    return conversation ? pick(conversation) : fallback
  })
}

function isOnScreen(scope: ConversationScope, id: string): boolean {
  const { route, visible } = get()
  return (
    visible &&
    route.name === 'conversation' &&
    route.desktopId === scope.desktopId &&
    route.workspaceId === scope.workspaceId &&
    route.conversationId === id
  )
}

/**
 * The host of one workspace's conversations: ids are only unique inside it. No editor, so no file capabilities;
 * `allowBypassPermissions` follows the computer's setting, as its own mode menu does.
 */
export function webClaudeHost(
  scope: ConversationScope,
  { root, allowBypassPermissions }: { root: string | null; allowBypassPermissions: boolean }
): ClaudeHost {
  return {
    root,
    allowBypassPermissions,
    agentTimes,
    useConversationField: (id, pick, fallback) => useConversationFieldOf(scope, id, pick, fallback),
    hasConversation: (id) => conversationOf(keyOf(scope, id)) !== null,
    isCardVisible: (id) => isOnScreen(scope, id),
    respond: (id, requestId, response) => respondPermission(scope, id, requestId, response),
    stopTask: (id, taskId) => stopTask(scope, id, taskId),
    setMode: (id, mode) => setMode(scope, id, mode),
    setModel: (id, model) => setModel(scope, id, model),
    setEffort: (id, effort) => setEffort(scope, id, effort),
    rewind: (id, messageUuid, what, text) => void rewindSession(scope, id, messageUuid, what, text),
    focusPrompt: focusShownPrompt,
    openUrl: openOnDevice
  }
}
