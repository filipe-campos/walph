// What a web client can ask a desktop to do. The desktop dispatcher implements every method (validating the
// arguments, which arrive as `unknown`) and the web client builds its proxy from `desktopRpcSpec`.
import type { ClaudeFavoriteCommand } from '../favoriteCommands'
import type { ClaudeApi, ClaudeAuthStatus, ClaudeConversationId, ClaudeSessionSummary } from '../types/claude'
import type {
  RemoteExport,
  RemoteFileList,
  RemoteHistoryPage,
  RemoteLoginOptions,
  RemoteLoginStarted,
  RemoteOpenOptions,
  RemoteOpened,
  RemotePromptInput,
  RemoteSnapshot,
  RemoteWorkspace,
  RemoteWorkspaceId
} from './types'

/** `ClaudeApi` methods a remote device calls as they are, with the workspace in front. */
type ClaudePassthrough =
  | 'interrupt'
  | 'stopTask'
  | 'respond'
  | 'setPermissionMode'
  | 'setModel'
  | 'setEffort'
  | 'commands'
  | 'contextUsage'
  | 'usage'
  | 'setSessionMeta'
  | 'markRead'
  | 'mcpStatus'
  | 'mcpToggle'
  | 'mcpReconnect'
  | 'mcpAuthenticate'
  | 'mcpSubmitCallback'
  | 'mcpClearAuth'
  | 'mcpAdd'
  | 'mcpRemove'

type InWorkspace<F> = F extends (...args: infer P) => infer R
  ? (workspaceId: RemoteWorkspaceId, ...args: P) => Promise<Awaited<R>>
  : never

export type DesktopRpcApi = { [K in ClaudePassthrough]: InWorkspace<ClaudeApi[K]> } & {
  workspaces(): Promise<RemoteWorkspace[]>
  snapshot(workspaceId: RemoteWorkspaceId, conversationId: ClaudeConversationId): Promise<RemoteSnapshot>
  history(
    workspaceId: RemoteWorkspaceId,
    conversationId: ClaudeConversationId,
    beforeUuid: string
  ): Promise<RemoteHistoryPage>
  /** Previous sessions of the folder (read from disk: works for a dormant workspace without loading it). */
  sessions(workspaceId: RemoteWorkspaceId): Promise<ClaudeSessionSummary[]>
  favoriteCommands(workspaceId: RemoteWorkspaceId): Promise<ClaudeFavoriteCommand[]>
  /** Opens (or resumes) a session in the desktop panel, loading the workspace in the background if dormant. */
  open(workspaceId: RemoteWorkspaceId, options: RemoteOpenOptions): Promise<RemoteOpened>
  /** Closes the session tab on the desktop. */
  close(workspaceId: RemoteWorkspaceId, conversationId: ClaudeConversationId): Promise<void>
  /** Forks the session; returns the new `sessionId` (open it with `open({ resume })`). */
  fork(workspaceId: RemoteWorkspaceId, conversationId: ClaudeConversationId): Promise<string>
  send(workspaceId: RemoteWorkspaceId, conversationId: ClaudeConversationId, input: RemotePromptInput): Promise<string>
  /** Rewinds code and/or conversation; the messages follow through the `rewound` event. */
  rewind(
    workspaceId: RemoteWorkspaceId,
    conversationId: ClaudeConversationId,
    messageUuid: string,
    what: { code: boolean; conversation: boolean }
  ): Promise<{ filesChanged: string[] }>
  exportMarkdown(workspaceId: RemoteWorkspaceId, conversationId: ClaudeConversationId): Promise<RemoteExport>
  setFavoriteCommands(
    workspaceId: RemoteWorkspaceId,
    commands: ClaudeFavoriteCommand[]
  ): Promise<ClaudeFavoriteCommand[]>
  projectFiles(workspaceId: RemoteWorkspaceId): Promise<RemoteFileList>
  /** The Claude account of the computer (global; the workspace only picks the CLI settings). */
  authStatus(workspaceId: RemoteWorkspaceId): Promise<ClaudeAuthStatus>
  /** Signs out on the computer and restarts the idle conversations of every window. */
  logout(workspaceId: RemoteWorkspaceId): Promise<void>
  loginStart(workspaceId: RemoteWorkspaceId, options: RemoteLoginOptions): Promise<RemoteLoginStarted>
  /** The code the sign-in page showed, typed into the running `claude auth login`. */
  loginSubmitCode(workspaceId: RemoteWorkspaceId, loginId: string, code: string): Promise<void>
  loginCancel(workspaceId: RemoteWorkspaceId, loginId: string): Promise<void>
}

export type DesktopRpcMethod = keyof DesktopRpcApi

export interface DesktopRpcEntry {
  /** Deadline of the call as seen by the caller; the relay and the desktop give up a little later. */
  timeoutMs: number
}

const QUICK = { timeoutMs: 15_000 }
const SLOW = { timeoutMs: 45_000 }

export const desktopRpcSpec: Readonly<Record<DesktopRpcMethod, DesktopRpcEntry>> = {
  workspaces: QUICK,
  snapshot: QUICK,
  history: QUICK,
  sessions: QUICK,
  favoriteCommands: QUICK,
  // A cold open loads the view, opens the folder, restores the session, reads the history and connects MCP servers.
  open: { timeoutMs: 90_000 },
  close: QUICK,
  fork: SLOW,
  send: QUICK,
  interrupt: QUICK,
  stopTask: QUICK,
  respond: QUICK,
  setPermissionMode: QUICK,
  setModel: QUICK,
  setEffort: QUICK,
  commands: QUICK,
  contextUsage: QUICK,
  usage: SLOW,
  setSessionMeta: QUICK,
  markRead: QUICK,
  mcpStatus: QUICK,
  mcpToggle: SLOW,
  mcpReconnect: SLOW,
  mcpAuthenticate: SLOW,
  mcpSubmitCallback: SLOW,
  mcpClearAuth: SLOW,
  mcpAdd: SLOW,
  mcpRemove: SLOW,
  rewind: { timeoutMs: 60_000 },
  exportMarkdown: SLOW,
  setFavoriteCommands: QUICK,
  projectFiles: SLOW,
  authStatus: SLOW,
  logout: SLOW,
  loginStart: SLOW,
  loginSubmitCode: QUICK,
  loginCancel: QUICK
}

export const isDesktopRpcMethod = (name: unknown): name is DesktopRpcMethod =>
  typeof name === 'string' && Object.hasOwn(desktopRpcSpec, name)
