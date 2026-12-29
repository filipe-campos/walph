// What a person does with a whole session from the phone, beyond the single calls of `conversationCommands.ts`: clear
// it, duplicate it, export it, rewind it.
import { userText } from '@shared/claude/conversation'
import { t } from '@shared/i18n'
import { attempt } from './attempt'
import { conversationOf, markClosing, unmarkClosing } from './conversationState'
import { getDraft, saveDraft } from './drafts'
import { downloadText, safeFileName } from './lib/download'
import { rpc } from './link'
import { notify } from './toasts'
import { navigateIfStill } from './routerActions'
import { setPromptText } from './promptBridge'
import { conversationKey, get, type ConversationScope } from './store'

const keyOf = (scope: ConversationScope, id: string): string => conversationKey(scope.desktopId, scope.workspaceId, id)

/**
 * `/clear`: a new session with the model, mode and effort of this one takes its place on screen and this one is closed.
 * `false` = nothing changed (the box keeps the text).
 */
export async function clearSession(scope: ConversationScope, id: string): Promise<boolean> {
  const key = keyOf(scope, id)
  const conversation = conversationOf(key)
  if (!conversation) return false
  // As on the desktop: leaving a running turn behind would lose what Claude is doing.
  if (conversation.status === 'working') {
    notify(t().claude.actions.waitToClear)
    return false
  }
  const from = get().route
  const opened = await attempt(
    () =>
      rpc(scope.desktopId).open(scope.workspaceId, {
        ...(conversation.model && { model: conversation.model }),
        permissionMode: conversation.permissionMode,
        ...(conversation.effort && { effort: conversation.effort })
      }),
    { format: (message) => t().web.conversation.clearFailed(message) }
  )
  if (!opened) return false
  markClosing(key)
  // The open call can take long: a person who went elsewhere meanwhile stays there (the new session is in the list).
  navigateIfStill(from, { name: 'conversation', ...scope, conversationId: opened.conversationId }, { replace: true })
  // A refusal to close the old one only leaves it in the list.
  await attempt(() => rpc(scope.desktopId).close(scope.workspaceId, id), {
    quiet: true,
    onError: () => unmarkClosing(key)
  })
  return true
}

/** "Duplicate": the desktop forks the transcript and the copy is opened like any resumed session. */
export async function duplicateSession(scope: ConversationScope, id: string): Promise<void> {
  const conversation = conversationOf(keyOf(scope, id))
  if (!conversation) return
  const from = get().route
  await attempt(async () => {
    const api = rpc(scope.desktopId)
    const sessionId = await api.fork(scope.workspaceId, id)
    const opened = await api.open(scope.workspaceId, {
      resume: sessionId,
      permissionMode: conversation.permissionMode,
      ...(conversation.effort && { effort: conversation.effort })
    })
    navigateIfStill(from, { name: 'conversation', ...scope, conversationId: opened.conversationId })
  })
}

/** "Export conversation (.md)": the desktop renders it and this device downloads it. */
export async function exportSession(scope: ConversationScope, id: string): Promise<void> {
  await attempt(async () => {
    const { fileName, markdown } = await rpc(scope.desktopId).exportMarkdown(scope.workspaceId, id)
    downloadText(safeFileName(fileName, 'conversation.md'), markdown)
    notify(t().claude.actions.toasts.conversationExported)
  })
}

const rewinding = new Set<string>()

/** Where the message of a rewind goes: an empty box takes it, a draft keeps its place and gets it at the end. */
function handBack(key: string, text: string): void {
  const draft = getDraft(key)
  if (draft.trim() === text.trim()) return
  const next = draft.trim() ? `${draft.replace(/\s+$/, '')}\n\n${text}` : text
  if (draft.trim()) notify(t().claude.actions.draftKept)
  // A prompt that is not mounted has nobody to write the draft for it.
  if (!setPromptText(key, next)) saveDraft(key, next)
}

/** Rolls the code and/or the conversation back to before a user message; the messages follow in a `rewound` event. */
export async function rewindSession(
  scope: ConversationScope,
  id: string,
  messageUuid: string,
  what: { code: boolean; conversation: boolean },
  text: string
): Promise<void> {
  const key = keyOf(scope, id)
  const conversation = conversationOf(key)
  if (!conversation) return
  // The CLI is writing: rewinding now corrupts the current turn.
  if (conversation.status === 'working') return notify(t().claude.actions.waitToRewind)
  if (rewinding.has(key)) return
  rewinding.add(key)
  const result = await attempt(() => rpc(scope.desktopId).rewind(scope.workspaceId, id, messageUuid, what)).finally(
    () => rewinding.delete(key)
  )
  if (!result) return
  if (what.conversation) handBack(key, text)
  if (what.code) notify(t().claude.actions.filesRestored(result.filesChanged.length))
}

/** The text of the last message the person sent, for "Try again" (`null` = nothing to repeat). */
export function lastUserText(scope: ConversationScope, id: string): string | null {
  const last = conversationOf(keyOf(scope, id))?.messages.findLast(
    (m) => m.role === 'user' && m.checkpoint && m.parentToolUseId === null
  )
  return (last && userText(last)) || null
}
