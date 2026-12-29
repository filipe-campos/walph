// Data that crosses the relay between a desktop and the web app. The desktop owns all of it; the relay only routes.
import type { ClaudeConversation } from '../claude/conversation'
import type {
  ClaudeAgentStatus,
  ClaudeConversationId,
  ClaudeConversationStatus,
  ClaudeEffort,
  ClaudeEvent,
  ClaudeImage,
  ClaudeMessage
} from '../types/claude'
import type { ClaudePermissionMode } from '../settings'

/** Stable id of a workspace across desktop restarts: a short hash of its folder, computed by the desktop. */
export type RemoteWorkspaceId = string

export interface RemoteConversationSummary {
  id: ClaudeConversationId
  sessionId: string | null
  title: string
  status: ClaudeConversationStatus
  agentStatus: ClaudeAgentStatus
  unread: number
  /** Permission requests, questions and elicitations waiting for an answer. */
  pending: number
  favorite: boolean
}

export interface RemoteWorkspace {
  id: RemoteWorkspaceId
  name: string
  root: string
  branch: string | null
  /** The workspace has a loaded view; a dormant one has no live conversations until it is opened. */
  live: boolean
  /** `claude.allowBypassPermissions` in effect for the workspace: whether the mode menu offers bypass. */
  allowBypassPermissions: boolean
  status: ClaudeAgentStatus
  unread: number
  conversations: RemoteConversationSummary[]
}

export interface RemoteDesktop {
  id: string
  name: string
  online: boolean
  platform: string | null
  appVersion: string | null
  /** ms since the epoch; `null` = never connected. */
  lastSeenAt: number | null
  /**
   * When the current connection started (`null` offline). A new value means the desktop reconnected: the events of
   * the gap are lost, so a device resyncs.
   */
  connectedAt: number | null
}

/** A conversation as the desktop sees it, with the newest page of messages (`hasMore` = older pages exist). */
export interface RemoteSnapshot {
  conversation: ClaudeConversation
  hasMore: boolean
}

export interface RemoteHistoryPage {
  messages: ClaudeMessage[]
  hasMore: boolean
}

/** A prompt from a remote device. */
export interface RemotePromptInput {
  text: string
  images: ClaudeImage[]
  /** Files or folders of the workspace (`@path`, `@path#L10-20`). */
  attachments?: RemoteAttachment[]
  /** Also send the file and selection open in the computer's editor (`claude.autoContext` of the window). */
  autoContext?: boolean
}

export interface RemoteAttachment {
  /** Relative to the workspace folder, `/`-separated; the desktop refuses anything outside it. */
  path: string
  startLine?: number
  endLine?: number
}

/** Files of the workspace for the `@` menu (paths relative to the folder). */
export interface RemoteFileList {
  files: string[]
  truncated: boolean
}

/** A conversation exported as Markdown, for the device to download. */
export interface RemoteExport {
  fileName: string
  markdown: string
}

export interface RemoteLoginOptions {
  method?: 'claudeai' | 'console' | 'sso'
  email?: string
}

/**
 * `claude auth login` running on the computer for a device: the page to open (where the sign-in ends with a code to
 * paste back), or `null` when the CLI printed none (already signed in, or it finished on its own).
 */
export interface RemoteLoginStarted {
  /** Ties the code and a cancel to this sign-in: another device starting its own ends this one. */
  loginId: string
  url: string | null
}

export interface RemoteOpenOptions {
  /** `sessionId` to resume; absent = new conversation. */
  resume?: string
  model?: string
  permissionMode?: ClaudePermissionMode
  effort?: ClaudeEffort
}

export interface RemoteOpened {
  conversationId: ClaudeConversationId
  sessionId: string | null
}

export type RemoteEvent =
  | { type: 'workspaces'; workspaces: RemoteWorkspace[] }
  | { type: 'claude'; workspaceId: RemoteWorkspaceId; event: ClaudeEvent }
  | { type: 'conversationRemoved'; workspaceId: RemoteWorkspaceId; conversationId: ClaudeConversationId }

/** A conversation a web client is looking at: the desktop streams its full event flow only for these. */
export interface RemoteTarget {
  workspaceId: RemoteWorkspaceId
  conversationId: ClaudeConversationId
}

/** A notification the desktop asks the relay to push to the paired devices. Plain text, already translated. */
export interface RemotePush {
  tag: string
  title: string
  body: string
  target: RemoteTarget
}

/**
 * What the relay sends through Web Push to the service worker of each paired device. Every push shows a notification:
 * browsers revoke subscriptions that receive silent ones (iOS) or show a generic notice instead (Chrome).
 */
export interface PushPayload {
  tag: string
  title: string
  body: string
  url: string
}

export type RemoteErrorCode =
  /** A translated message from the desktop (`UserError`). */
  | 'user'
  | 'closed'
  | 'usageTimeout'
  | 'invalidReport'
  | 'unexpected'
  | 'badRequest'
  | 'notAllowed'
  | 'workspaceGone'
  | 'conversationGone'
  | 'timeout'
  | 'desktopOffline'
  /** The answer would not fit in a frame (`REMOTE_MAX_FRAME_BYTES`). */
  | 'tooLarge'

export interface RemoteError {
  code: RemoteErrorCode
  message: string
}
