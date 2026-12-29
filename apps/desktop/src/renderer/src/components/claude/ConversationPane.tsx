import { memo, useMemo } from 'react'
import { newClaudeConversation, retryWake, startFreshInTab } from '../../claudeLifecycle'
import { openClaudeLogin } from '../../claudeLogin'
import { interruptConversation, retryLastPrompt } from '../../claudePromptActions'
import { useStore } from '../../store'
import { selectConversation } from '../../lib/claudeSelectors'
import { loadStep } from '@shared/claude/conversation'
import { rateLimitKey } from '@ui/claude/lib/claudeRateLimit'
import { AgentsStrip } from '@ui/claude/AgentsStrip'
import { ConversationBanner, LoadingNote, type BannerActions } from '@ui/claude/ConversationNotices'
import { ClaudeFind } from './ClaudeFind'
import { FavoriteCommands } from './FavoriteCommands'
import { PromptBox } from './PromptBox'
import { RateLimitBanner } from '@ui/claude/RateLimitBanner'
import { Timeline } from '@ui/claude/Timeline'

/**
 * A whole conversation (list + box). All stay mounted and the inactive ones hidden: scroll and draft survive a tab
 * switch.
 */
export const ConversationPane = memo(function ConversationPane({
  id,
  tabKey,
  active
}: {
  id: string
  /** Stable tab key (links the `tabpanel` to the tab that labels it). */
  tabKey: string
  active: boolean
}) {
  // Each pane subscribes to its own conversation: the streaming of one does not re-render the others.
  const conversation = useStore(selectConversation(id))
  const findOpen = useStore((s) => s.claudeFindId === id)
  const actions = useMemo<BannerActions>(
    () => ({
      login: () => void openClaudeLogin(),
      newConversation: () => void newClaudeConversation(),
      retry: () => retryLastPrompt(id),
      retryWake: () => retryWake(id),
      startFresh: () => startFreshInTab(id)
    }),
    [id]
  )
  if (!conversation) return null
  const loading = loadStep(conversation) !== null
  return (
    <div
      className="claude-pane"
      role="tabpanel"
      id={`claude-panel-${tabKey}`}
      aria-labelledby={`claude-tab-${tabKey}`}
      hidden={!active}
      onKeyDown={(e) => {
        // Esc anywhere in the panel (list, cards, buttons) interrupts Claude. Whoever already used the Esc (menus,
        // fields, prompt box) marked the event; text fields have their own Esc.
        if (e.key !== 'Escape' || e.defaultPrevented || e.nativeEvent.isComposing) return
        if (conversation.status !== 'working') return
        if (
          (e.target as HTMLElement).closest(
            'input, textarea, select, [contenteditable="true"], .claude-card, [role="menu"], [role="listbox"]'
          )
        )
          return
        e.preventDefault()
        interruptConversation(conversation.id)
      }}
    >
      {/* A hidden panel/tab does not keep the list in the DOM (nor the markdown being generated); with a pending
          request it stays, so the card draft is not lost (answers, comment). */}
      {(active || conversation.permissions.length > 0) && <Timeline conversation={conversation} active={active} />}
      {findOpen && <ClaudeFind conversationId={conversation.id} active={active} />}
      <ConversationBanner conversation={conversation} actions={actions} />
      <LoadingNote conversation={conversation} />
      <AgentsStrip conversation={conversation} active={active} />
      <FavoriteCommands conversationId={conversation.id} commands={conversation.commands} active={active} />
      {conversation.rateLimit && (
        <RateLimitBanner key={rateLimitKey(conversation.rateLimit)} limit={conversation.rateLimit} />
      )}
      <PromptBox
        conversationId={conversation.id}
        suggestion={conversation.suggestion}
        commands={conversation.commands}
        working={conversation.status === 'working'}
        loading={loading}
      />
    </div>
  )
})
