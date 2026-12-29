// The calls a paired device makes (`DesktopRpcApi`), checked as strictly as the IPC from the window: every argument is
// `unknown`. A device can do what the Claude panel does; the window's own gates (bypass allowed by the settings, edit
// approval against the saved file) apply the same way.

import type { WebContents } from 'electron'
import { t } from '@shared/i18n'
import { isRecord } from '@shared/guards'
import { parseFavoriteCommands } from '@shared/favoriteCommands'
import { samePath } from '@shared/pathCompare'
import { desktopRpcSpec, type DesktopRpcApi, type DesktopRpcMethod } from '@shared/remote/rpc'
import type { RemoteFileList, RemoteLoginOptions } from '@shared/remote/types'
import type { ClaudeAttachment, ClaudePermissionRequest } from '@shared/types'
import { remoteAuthStatus, remoteLoginCommand, remoteSignOut } from '../claude/authCli'
import {
  parseCallbackUrl,
  parseMcpEnabled,
  parseMcpScope,
  parseServerName,
  validateMcpServerInput
} from '../claude/mcp'
import { conversationView } from '../claude/mirror'
import {
  conversationsOf,
  editorContextOf,
  findConversation,
  markConversationRead,
  restartEveryView
} from '../claude/registry'
import { cancelRemoteLogin, startRemoteLogin, submitRemoteLoginCode } from '../claude/remoteLogin'
import { requestFromView } from '../claude/remoteRequests'
import { readTextOrNull } from '../claude/safePath'
import { isSessionId, parseMetaPatch } from '../claude/sessionMeta'
import { conversationMarkdown, forkConversation, listSessions, updateSessionMeta } from '../claude/sessions'
import { favoriteCommands } from '../claude/stores'
import {
  isPermissionMode,
  parseEffortOrNull,
  parseModel,
  parsePromptInput,
  parseResponse,
  parseRewind,
  parseStartOptions,
  parseTaskId
} from '../claude/validate'
import { getFileList, invalidateFileList } from '../files/fileListCache'
import { resolveInsideRoot } from '../fs/paths'
import { send } from '../window/send'
import { liveContents, loadWorkspaceInBackground, type Workspace } from '../window/windows'
import { RemoteFailure } from './errors'
import { touchRoot } from './leases'
import { newestPage, pageBefore } from './paging'
import { projectConversation, projectMessage } from './projection'
import { findRemoteWorkspace, listRemoteWorkspaces } from './workspaces'

type RootedWorkspace = Workspace & { root: string }

export type DesktopRpcHandlers = {
  [K in DesktopRpcMethod]: (...args: unknown[]) => ReturnType<DesktopRpcApi[K]>
}

const MAX_EDIT_BYTES = 4 * 1024 * 1024
const MAX_ATTACHMENTS = 50
// The `@` menu of a phone: more than this only makes the frame heavy (and long paths could overflow it).
const MAX_PROJECT_FILES = 20_000
const MAX_PROJECT_FILE_CHARS = 2 * 1024 * 1024
const LOGIN_METHODS: ReadonlySet<string> = new Set<NonNullable<RemoteLoginOptions['method']>>([
  'claudeai',
  'console',
  'sso'
])
const EMAIL = /^[^\s@-][^\s@]*@[^\s@]+$/
// The deadline of the view is shorter than the caller's, so the device gets the view's error and not a timeout.
const VIEW_MARGIN_MS = 5_000

function workspace(id: unknown): RootedWorkspace {
  const ws = findRemoteWorkspace(id)
  if (!ws) throw new RemoteFailure('workspaceGone', t().remote.host.workspaceGone)
  return ws
}

const badRequest = (): never => {
  throw new RemoteFailure('badRequest', t().remote.host.badRequest)
}

/** The view of the workspace, loaded in the background when dormant. */
async function viewOf(ws: RootedWorkspace): Promise<WebContents> {
  touchRoot(ws.root)
  const wc = liveContents(ws) ?? (await loadWorkspaceInBackground(ws))
  if (!wc) throw new RemoteFailure('workspaceGone', t().remote.host.workspaceGone)
  return wc
}

function liveView(ws: RootedWorkspace): WebContents {
  const wc = liveContents(ws)
  if (!wc) throw new RemoteFailure('conversationGone', t().remote.host.conversationGone)
  return wc
}

function conversationIn(workspaceId: unknown, conversationId: unknown) {
  const ws = workspace(workspaceId)
  const wc = liveView(ws)
  const conversation = findConversation(wc, conversationId)
  if (!conversation) throw new RemoteFailure('conversationGone', t().remote.host.conversationGone)
  return { ws, wc, conversation }
}

const sameText = (a: string, b: string): boolean => a.replace(/\r\n?/g, '\n') === b.replace(/\r\n?/g, '\n')

/** What the window checks before accepting an edit: no unsaved buffer of the file, disk still as proposed against. */
async function editStillApplies(wc: WebContents, request: Extract<ClaudePermissionRequest, { kind: 'edit' }>) {
  if (editorContextOf(wc).openFiles.some((f) => f.dirty && samePath(f.path, request.path))) return 'dirty'
  const disk = (await readTextOrNull(request.path, MAX_EDIT_BYTES)) ?? ''
  return sameText(disk, request.original) ? 'ok' : 'changed'
}

/** Workspace-relative paths of the device made absolute; anything outside the folder is refused. */
async function attachmentsIn(root: string, raw: unknown): Promise<ClaudeAttachment[]> {
  if (raw === undefined) return []
  if (!Array.isArray(raw) || raw.length > MAX_ATTACHMENTS) return badRequest()
  return Promise.all(
    raw.map(async (item: unknown) => {
      if (!isRecord(item) || typeof item.path !== 'string') return badRequest()
      return { ...item, path: await resolveInsideRoot(root, item.path) }
    })
  )
}

function capFiles(files: string[], truncated: boolean): RemoteFileList {
  let chars = 0
  for (let i = 0; i < files.length; i++) {
    chars += (files[i]?.length ?? 0) + 3
    if (i >= MAX_PROJECT_FILES || chars > MAX_PROJECT_FILE_CHARS) return { files: files.slice(0, i), truncated: true }
  }
  return { files, truncated }
}

/** `RemoteLoginOptions` as `claude auth login` flags. */
function loginArgs(raw: unknown): string[] {
  const { method, email } = isRecord(raw) ? raw : {}
  const args = typeof method === 'string' && LOGIN_METHODS.has(method) ? [`--${method}`] : []
  if (email === undefined) return args
  if (typeof email !== 'string' || email.length > 320 || !EMAIL.test(email)) return badRequest()
  return [...args, '--email', email]
}

export function createDesktopRpcHandlers(): DesktopRpcHandlers {
  return {
    workspaces: () => Promise.resolve(listRemoteWorkspaces()),

    snapshot: (workspaceId, conversationId) => {
      const { wc, conversation } = conversationIn(workspaceId, conversationId)
      const view = conversationView(wc, conversation.id)
      if (!view) throw new RemoteFailure('conversationGone', t().remote.host.conversationGone)
      const page = newestPage(view)
      return Promise.resolve({ ...page, conversation: projectConversation(page.conversation) })
    },

    history: (workspaceId, conversationId, beforeUuid) => {
      const { wc, conversation } = conversationIn(workspaceId, conversationId)
      const view = conversationView(wc, conversation.id)
      if (!view || typeof beforeUuid !== 'string') return Promise.resolve({ messages: [], hasMore: false })
      const page = pageBefore(view.messages, beforeUuid)
      return Promise.resolve({ ...page, messages: page.messages.map(projectMessage) })
    },

    sessions: async (workspaceId) => listSessions(workspace(workspaceId).root),

    favoriteCommands: async (workspaceId) => favoriteCommands().load(workspace(workspaceId).root),

    open: async (workspaceId, options) => {
      const ws = workspace(workspaceId)
      const parsed = parseStartOptions(options)
      const wc = await viewOf(ws)
      const live = parsed.resume
        ? conversationsOf(wc).find((c) => c.isOpen && c.currentSessionId === parsed.resume)
        : undefined
      const id =
        live?.id ??
        (await requestFromView(
          wc,
          { kind: 'open', root: ws.root, options: parsed },
          desktopRpcSpec.open.timeoutMs - VIEW_MARGIN_MS
        ))
      return { conversationId: id, sessionId: findConversation(wc, id)?.currentSessionId ?? null }
    },

    close: async (workspaceId, conversationId) => {
      const { ws, wc, conversation } = conversationIn(workspaceId, conversationId)
      await requestFromView(
        wc,
        { kind: 'close', root: ws.root, id: conversation.id },
        desktopRpcSpec.close.timeoutMs - VIEW_MARGIN_MS
      )
    },

    fork: async (workspaceId, conversationId) => {
      const { ws, conversation } = conversationIn(workspaceId, conversationId)
      return forkConversation(conversation, ws.root)
    },

    send: async (workspaceId, conversationId, input) => {
      const { ws, wc, conversation } = conversationIn(workspaceId, conversationId)
      const raw = isRecord(input) ? input : {}
      const context = raw.autoContext === true ? editorContextOf(wc) : null
      const parsed = parsePromptInput({
        text: raw.text,
        images: raw.images,
        attachments: await attachmentsIn(ws.root, raw.attachments),
        activeFile: context?.activeFile ?? null,
        selection: context?.selection ?? null
      })
      touchRoot(ws.root)
      return conversation.send(parsed)
    },

    interrupt: async (workspaceId, conversationId) =>
      conversationIn(workspaceId, conversationId).conversation.interrupt(),

    stopTask: async (workspaceId, conversationId, taskId) =>
      conversationIn(workspaceId, conversationId).conversation.stopTask(parseTaskId(taskId)),

    respond: async (workspaceId, conversationId, requestId, response) => {
      const { wc, conversation } = conversationIn(workspaceId, conversationId)
      if (typeof requestId !== 'string') return badRequest()
      const parsed = parseResponse(response)
      const request = conversation.pendingRequest(requestId)
      if (parsed.behavior === 'allow' && request?.kind === 'edit') {
        const check = await editStillApplies(wc, request)
        if (check === 'dirty') throw new RemoteFailure('notAllowed', t().remote.host.editDirty)
        if (check === 'changed') {
          conversation.respond(requestId, {
            behavior: 'deny',
            message: 'The user saved changes to this file; read it again before proposing the edit.'
          })
          throw new RemoteFailure('user', t().remote.host.editChanged)
        }
      }
      return conversation.respond(requestId, parsed, { openUrl: false })
    },

    setPermissionMode: async (workspaceId, conversationId, mode) => {
      const { conversation } = conversationIn(workspaceId, conversationId)
      if (!isPermissionMode(mode)) return badRequest()
      await conversation.setPermissionMode(mode)
    },

    setModel: async (workspaceId, conversationId, model) =>
      conversationIn(workspaceId, conversationId).conversation.setModel(parseModel(model)),

    setEffort: async (workspaceId, conversationId, effort) =>
      conversationIn(workspaceId, conversationId).conversation.setEffort(parseEffortOrNull(effort)),

    commands: async (workspaceId, conversationId) =>
      conversationIn(workspaceId, conversationId).conversation.slashCommands(),

    contextUsage: async (workspaceId, conversationId) =>
      conversationIn(workspaceId, conversationId).conversation.contextUsage(),

    usage: async (workspaceId, conversationId) => conversationIn(workspaceId, conversationId).conversation.usage(),

    setSessionMeta: async (workspaceId, sessionId, patch) => {
      const ws = workspace(workspaceId)
      if (!isSessionId(sessionId)) return badRequest()
      await updateSessionMeta(liveContents(ws), ws.root, sessionId, parseMetaPatch(patch))
    },

    markRead: (workspaceId, conversationId) => {
      const { wc, conversation } = conversationIn(workspaceId, conversationId)
      markConversationRead(wc, conversation.id, 'remote')
      return Promise.resolve()
    },

    mcpStatus: async (workspaceId, conversationId) =>
      conversationIn(workspaceId, conversationId).conversation.mcp.status(),

    mcpToggle: async (workspaceId, conversationId, name, enabled) =>
      conversationIn(workspaceId, conversationId).conversation.mcp.toggle(
        parseServerName(name),
        parseMcpEnabled(enabled)
      ),

    mcpReconnect: async (workspaceId, conversationId, name) =>
      conversationIn(workspaceId, conversationId).conversation.mcp.reconnect(parseServerName(name)),

    // The device opens the page itself; the computer's browser stays shut.
    mcpAuthenticate: async (workspaceId, conversationId, name) =>
      conversationIn(workspaceId, conversationId).conversation.mcp.authenticate(parseServerName(name), {
        openBrowser: false
      }),

    mcpSubmitCallback: async (workspaceId, conversationId, name, url) =>
      conversationIn(workspaceId, conversationId).conversation.mcp.submitCallback(
        parseServerName(name),
        parseCallbackUrl(url)
      ),

    mcpClearAuth: async (workspaceId, conversationId, name) =>
      conversationIn(workspaceId, conversationId).conversation.mcp.clearAuth(parseServerName(name)),

    mcpAdd: async (workspaceId, conversationId, input) =>
      conversationIn(workspaceId, conversationId).conversation.mcp.add(validateMcpServerInput(input)),

    mcpRemove: async (workspaceId, conversationId, name, scope) =>
      conversationIn(workspaceId, conversationId).conversation.mcp.remove(parseServerName(name), parseMcpScope(scope)),

    rewind: async (workspaceId, conversationId, messageUuid, what) => {
      const { ws, conversation } = conversationIn(workspaceId, conversationId)
      if (typeof messageUuid !== 'string') return badRequest()
      touchRoot(ws.root)
      const { filesChanged } = await conversation.rewind(messageUuid, parseRewind(what))
      return { filesChanged }
    },

    exportMarkdown: (workspaceId, conversationId) =>
      Promise.resolve(conversationMarkdown(conversationIn(workspaceId, conversationId).conversation)),

    setFavoriteCommands: async (workspaceId, commands) => {
      const ws = workspace(workspaceId)
      const saved = await favoriteCommands().save(ws.root, parseFavoriteCommands(commands))
      const wc = liveContents(ws)
      if (wc) send(wc, 'claude:favoriteCommandsChanged', ws.root)
      return saved
    },

    projectFiles: async (workspaceId) => {
      const ws = workspace(workspaceId)
      // Only a live view's watcher keeps the cached list fresh.
      if (!liveContents(ws)) invalidateFileList(ws.root)
      const list = await getFileList(ws.root)
      return capFiles(list.files, list.truncated)
    },

    authStatus: async (workspaceId) => remoteAuthStatus(workspace(workspaceId).root),

    logout: async (workspaceId) => {
      await remoteSignOut(workspace(workspaceId).root)
      await restartEveryView()
    },

    loginStart: async (workspaceId, options) => {
      const ws = workspace(workspaceId)
      const args = loginArgs(options)
      const launch = await remoteLoginCommand(ws.root)
      return startRemoteLogin({ ...launch, args: [...launch.args, ...args], cwd: ws.root }, () => {
        void restartEveryView()
      })
    },

    loginSubmitCode: async (workspaceId, loginId, code) => {
      workspace(workspaceId)
      await submitRemoteLoginCode(loginId, code)
    },

    loginCancel: (workspaceId, loginId) => {
      workspace(workspaceId)
      cancelRemoteLogin(loginId)
      return Promise.resolve()
    }
  }
}
