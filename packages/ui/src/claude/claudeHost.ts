import { createContext, useContext } from 'react'
import type { ClaudeConversation } from '@shared/claude/conversation'
import type { ClaudePermissionMode } from '@shared/settings'
import type { ClaudeEffort, ClaudePermissionRequest, ClaudePermissionResponse } from '@shared/types'
import type { AgentTimes } from './lib/claudeAgents'

type EditPermissionRequest = Extract<ClaudePermissionRequest, { kind: 'edit' }>

/** The app reviews an edit proposal in a diff view of its own (the card then only opens and decides it). */
interface EditReview {
  openDiff(conversationId: string, request: EditPermissionRequest): void
  accept(conversationId: string, requestId: string): void
  reject(conversationId: string, requestId: string, reason: string): void
}

/**
 * What the Claude conversation components need from the app: the conversation state, the actions on it and the
 * capabilities only some apps have. A capability that is absent hides the control that would use it.
 */
export interface ClaudeHost {
  /** Folder the conversation works in: paths are shown relative to it and file links resolve against it. */
  root: string | null
  allowBypassPermissions: boolean
  /** First-seen times of the subagents, recorded outside React before the message reaches the state. */
  agentTimes: AgentTimes

  /** Subscribes to one field of a conversation (`pick` returns a reference stored in it, `fallback` a constant). */
  useConversationField<T>(id: string | null, pick: (conversation: ClaudeConversation) => T, fallback: T): T
  hasConversation(id: string): boolean
  /** Is the conversation on screen, so a card may take focus? */
  isCardVisible(conversationId: string): boolean

  /** Resolves `true` when the answer was accepted; a refusal leaves the request pending. */
  respond(conversationId: string, requestId: string, response: ClaudePermissionResponse): Promise<boolean>
  stopTask(conversationId: string, taskId: string): Promise<boolean>
  setMode(conversationId: string, mode: ClaudePermissionMode): void
  setModel(conversationId: string, model: string): void
  /** `null` = the model's default effort. */
  setEffort(conversationId: string, effort: ClaudeEffort | null): void

  /** Opens a file cited by the conversation, at `line`/`column` (1-based) when given. */
  openPath?(raw: string, line?: number, column?: number): void
  /** Shows what a turn changed in a file. */
  reviewChangedFile?(raw: string): void
  /** Rolls the code and/or the conversation back to before a user message. */
  rewind?(
    conversationId: string,
    messageUuid: string,
    what: { code: boolean; conversation: boolean },
    text: string
  ): void
  focusPrompt?(): void
  /**
   * Opens a page on the device the person is holding (a URL elicitation): the app runs somewhere other than the
   * computer that asked for it, so "open in browser" would open it out of sight.
   */
  openUrl?(url: string): void
  editReview?: EditReview
}

export const ClaudeHostContext = createContext<ClaudeHost | null>(null)

export function useClaudeHost(): ClaudeHost {
  const host = useContext(ClaudeHostContext)
  if (!host) throw new Error('ClaudeHostContext.Provider is missing: wrap the Claude components in it.')
  return host
}
