// What the shared UI (`@ui/*`) asks of the app, answered with the store and the action modules.
import type { Locale } from '@shared/i18n'
import type { ClaudeHost } from '@ui/claude/claudeHost'
import type { ThemeKind, UiHost } from '@ui/host'
import { copyText } from './clipboard'
import { agentTimes } from './claudeEvents'
import { setConversationEffort, setConversationMode, setConversationModel } from './claudeConversationSettings'
import { acceptEdit, openProposalDiff, rejectEdit, respondPermission } from './claudePermissions'
import { stopBackgroundTask } from './claudePromptActions'
import { focusPrompt } from './claudePromptBridge'
import { rewindConversation } from './claudeRewind'
import { openPathFromClaude, reviewChangedFile } from './claudeEditorContext'
import { isVisible } from './claudeVisibility'
import { useConversationField } from './components/claude/useConversation'
import { selectConversation } from './lib/claudeSelectors'
import { get } from './store'

export function desktopUiHost(locale: Locale, themeKind: ThemeKind): UiHost {
  return {
    platform: window.api.platform,
    locale,
    themeKind,
    copyText,
    openExternal: (url) => void window.api.window.openExternal(url)
  }
}

export function desktopClaudeHost(root: string | null, allowBypassPermissions: boolean): ClaudeHost {
  return {
    root,
    allowBypassPermissions,
    agentTimes,
    useConversationField,
    hasConversation: (id) => selectConversation(id)(get()) !== undefined,
    isCardVisible: isVisible,
    respond: respondPermission,
    stopTask: stopBackgroundTask,
    setMode: setConversationMode,
    setModel: setConversationModel,
    setEffort: setConversationEffort,
    openPath: (raw, line, column) => void openPathFromClaude(raw, line, column),
    reviewChangedFile,
    rewind: (id, messageUuid, what, text) => void rewindConversation(id, messageUuid, what, text),
    focusPrompt,
    editReview: {
      openDiff: openProposalDiff,
      accept: (id, requestId) => void acceptEdit(id, requestId),
      reject: rejectEdit
    }
  }
}
