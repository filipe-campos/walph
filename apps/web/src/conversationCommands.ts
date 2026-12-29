// What a person does to a conversation from the phone: answer, interrupt, change mode, model and effort, rename,
// favorite, close, open another. Every call goes to the desktop that owns the session.
import { removePermission, setUserTitle, type ClaudeConversation } from '@shared/claude/conversation'
import { t } from '@shared/i18n'
import type { RemoteOpened, RemoteOpenOptions } from '@shared/remote/types'
import type {
  ClaudeEffort,
  ClaudePermissionMode,
  ClaudePermissionResponse,
  ClaudeSessionSummary,
  ClaudeSlashCommand
} from '@shared/types'
import { attempt } from './attempt'
import { conversationOf, markClosing, unmarkClosing, updateConversation } from './conversationState'
import { rpc } from './link'
import { navigateIfStill } from './routerActions'
import { conversationKey, get, set, type ConversationScope } from './store'
import { notify } from './toasts'

const keyOf = (scope: ConversationScope, id: string): string => conversationKey(scope.desktopId, scope.workspaceId, id)

/** Opens (or resumes) a session on the desktop and shows it. */
export async function openSession(scope: ConversationScope, options: RemoteOpenOptions): Promise<boolean> {
  const from = get().route
  const opened: RemoteOpened | undefined = await attempt(() => rpc(scope.desktopId).open(scope.workspaceId, options))
  if (!opened) return false
  navigateIfStill(from, { name: 'conversation', ...scope, conversationId: opened.conversationId })
  return true
}

export function interrupt(scope: ConversationScope, id: string): void {
  void attempt(() => rpc(scope.desktopId).interrupt(scope.workspaceId, id))
}

export async function stopTask(scope: ConversationScope, id: string, taskId: string): Promise<boolean> {
  return attempt(
    () =>
      rpc(scope.desktopId)
        .stopTask(scope.workspaceId, id, taskId)
        .then(() => true),
    {
      fallback: false
    }
  )
}

const responding = new Set<string>()

/**
 * Answers a permission request, question or elicitation. The card goes once the desktop accepted the answer; a refusal
 * (`false`) leaves it so it can be fixed.
 */
export async function respondPermission(
  scope: ConversationScope,
  id: string,
  requestId: string,
  response: ClaudePermissionResponse
): Promise<boolean> {
  const key = keyOf(scope, id)
  if (!conversationOf(key)?.permissions.some((p) => p.requestId === requestId) || responding.has(requestId))
    return false
  responding.add(requestId)
  try {
    const accepted = await attempt<boolean | null>(
      () => rpc(scope.desktopId).respond(scope.workspaceId, id, requestId, response),
      { fallback: null }
    )
    if (accepted === null) return false
    if (!accepted) {
      notify(t().claude.actions.answerRefused, 'error')
      return false
    }
    updateConversation(key, (c) => removePermission(c, requestId))
    return true
  } finally {
    responding.delete(requestId)
  }
}

export function setMode(scope: ConversationScope, id: string, mode: ClaudePermissionMode): void {
  const key = keyOf(scope, id)
  const before = conversationOf(key)?.permissionMode
  if (!before || before === mode) return
  updateConversation(key, (c) => ({ ...c, permissionMode: mode }))
  void attempt(() => rpc(scope.desktopId).setPermissionMode(scope.workspaceId, id, mode), {
    onError: () => updateConversation(key, (c) => (c.permissionMode === mode ? { ...c, permissionMode: before } : c))
  })
}

/** An effort the new model does not accept goes back to the model default (`null`). */
export function setModel(scope: ConversationScope, id: string, model: string): void {
  const key = keyOf(scope, id)
  const conversation = conversationOf(key)
  if (!conversation || conversation.model === model) return
  const { model: beforeModel, effort: beforeEffort } = conversation
  const accepted = conversation.models.find((m) => m.value === model)?.efforts ?? []
  const resetEffort = beforeEffort !== null && !accepted.includes(beforeEffort)
  updateConversation(key, (c) => ({ ...c, model, effort: resetEffort ? null : c.effort }))
  void attempt(
    async () => {
      const api = rpc(scope.desktopId)
      await api.setModel(scope.workspaceId, id, model)
      if (resetEffort) await api.setEffort(scope.workspaceId, id, null)
    },
    {
      onError: () =>
        updateConversation(key, (c) =>
          c.model === model
            ? { ...c, model: beforeModel, effort: resetEffort && c.effort === null ? beforeEffort : c.effort }
            : c
        )
    }
  )
}

/** `null` = the model's default effort. */
export function setEffort(scope: ConversationScope, id: string, effort: ClaudeEffort | null): void {
  const key = keyOf(scope, id)
  const conversation = conversationOf(key)
  if (!conversation || conversation.effort === effort) return
  const before = conversation.effort
  updateConversation(key, (c) => ({ ...c, effort }))
  void attempt(() => rpc(scope.desktopId).setEffort(scope.workspaceId, id, effort), {
    onError: () => updateConversation(key, (c) => (c.effort === effort ? { ...c, effort: before } : c))
  })
}

function sessionIdOf(conversation: ClaudeConversation | null): string | null {
  return conversation?.sessionId ?? null
}

/** Renames the session; an empty title goes back to the automatic one. */
export function renameSession(scope: ConversationScope, id: string, title: string): void {
  const key = keyOf(scope, id)
  const conversation = conversationOf(key)
  const sessionId = sessionIdOf(conversation)
  if (!conversation || !sessionId) return
  const before = { userTitle: conversation.userTitle, title: conversation.title }
  const next = title.trim() || null
  updateConversation(key, (c) => setUserTitle(c, next))
  void attempt(() => rpc(scope.desktopId).setSessionMeta(scope.workspaceId, sessionId, { title: next }), {
    onError: () => updateConversation(key, (c) => ({ ...c, ...before }))
  })
}

export function toggleFavorite(scope: ConversationScope, id: string): void {
  const key = keyOf(scope, id)
  const conversation = conversationOf(key)
  const sessionId = sessionIdOf(conversation)
  if (!conversation || !sessionId) return
  const favorite = !conversation.favorite
  updateConversation(key, (c) => ({ ...c, favorite }))
  void attempt(() => rpc(scope.desktopId).setSessionMeta(scope.workspaceId, sessionId, { favorite }), {
    onError: () => updateConversation(key, (c) => ({ ...c, favorite: !favorite }))
  })
}

/** Closes the session on the desktop and leaves its screen. */
export async function closeSession(scope: ConversationScope, id: string): Promise<boolean> {
  const key = keyOf(scope, id)
  const from = get().route
  markClosing(key)
  const done = await attempt(
    () =>
      rpc(scope.desktopId)
        .close(scope.workspaceId, id)
        .then(() => true),
    {
      fallback: false,
      onError: () => unmarkClosing(key)
    }
  )
  if (done) navigateIfStill(from, { name: 'workspace', ...scope }, { replace: true })
  return done
}

/** The `/usage` report of the session, shown in a sheet over the conversation. */
export async function loadUsage(scope: ConversationScope, id: string): Promise<void> {
  const key = keyOf(scope, id)
  set({ usage: { key, status: 'loading', report: null } })
  // `null` is an answer (this Claude Code does not report usage); `undefined` is a failure the sheet words itself.
  const report = await attempt(() => rpc(scope.desktopId).usage(scope.workspaceId, id), { quiet: true })
  set((s) =>
    s.usage?.key === key
      ? { usage: report === undefined ? { key, status: 'error', report: null } : { key, status: 'ready', report } }
      : s
  )
}

export const closeUsage = (): void => set({ usage: null })

/** The `/` menu list, read again on every open so new command files show up; `null` = it could not be read. */
export async function loadSlashCommands(scope: ConversationScope, id: string): Promise<ClaudeSlashCommand[] | null> {
  return attempt(() => rpc(scope.desktopId).commands(scope.workspaceId, id), { quiet: true, fallback: null })
}

/** The previous sessions of the workspace, read from the computer's disk (the history search lists them). */
export function listSessions(scope: ConversationScope): Promise<ClaudeSessionSummary[]> {
  return attempt(() => rpc(scope.desktopId).sessions(scope.workspaceId), {
    fallback: [],
    format: (message) => t().claude.actions.failed(message)
  })
}
