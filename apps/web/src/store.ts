// The single zustand store of the web app: state, selectors and `get`/`set`. Actions are the exported functions of the
// modules beside it (`<domain>Actions.ts`); none of them is imported here.
import { create } from 'zustand'
import { subscribeWithSelector } from 'zustand/middleware'
import type { ClaudeConversation } from '@shared/claude/conversation'
import { getLocale, type LanguageSetting, type Locale } from '@shared/i18n'
import type { RemoteDevice } from '@shared/remote/http'
import type { ClaudeFavoriteCommand } from '@shared/favoriteCommands'
import type { RemoteDesktop, RemoteLoginOptions, RemoteWorkspace } from '@shared/remote/types'
import type { ClaudeSessionSummary, ClaudeUsageReport } from '@shared/types'
import type { ThemeKind } from '@ui/host'
import { parseRoute, type Route } from './lib/route'
import { readFlag, readLanguage, readTheme, STORAGE_KEYS, themeKindOf, type ThemeSetting } from './lib/preferences'
import type { PushSupport } from './lib/webPush'
import type { SocketState } from './remote/socket'

type LoadStatus = 'loading' | 'ready' | 'error'

interface WorkspaceList {
  status: LoadStatus
  list: readonly RemoteWorkspace[]
}

interface SessionList {
  status: LoadStatus
  list: readonly ClaudeSessionSummary[]
}

/** Why a conversation could not be shown: the desktop is away, or the session no longer exists there. */
export type ConversationFailure = 'offline' | 'gone' | 'other'

export interface ConversationEntry {
  status: LoadStatus
  conversation: ClaudeConversation | null
  /** Older messages exist on the desktop. */
  hasMore: boolean
  loadingMore: boolean
  /** The last read failed: what is shown may lack what happened since. It is read again. */
  stale: boolean
  failure: ConversationFailure | null
}

interface Toast {
  id: number
  text: string
  tone: 'info' | 'error'
}

interface NotificationsState {
  support: PushSupport
  permission: NotificationPermission | 'unsupported'
  /** This browser has a push subscription the relay knows. */
  subscribed: boolean
  busy: boolean
}

interface UsageState {
  key: string
  status: LoadStatus
  /** `null` with `ready` = this Claude Code version does not report usage. */
  report: ClaudeUsageReport | null
}

/** Where a conversation lives: its id is only meaningful on this desktop and workspace. */
export interface ConversationScope {
  desktopId: string
  workspaceId: string
}

export type LoginMethod = NonNullable<RemoteLoginOptions['method']>

/**
 * The sign-in sheet. `choose` asks how, `starting` waits for the computer to print the page, `code` waits for the code
 * the page shows, `submitting` hands it to the CLI and `done` confirms the account.
 */
export interface LoginState {
  scope: ConversationScope
  /** Moves on every open and every start: an answer of an older attempt is not for this sheet. */
  attempt: number
  /** The sign-in running on the computer (known once it started); a code or a cancel names it. */
  loginId: string | null
  phase: 'choose' | 'starting' | 'code' | 'submitting' | 'done'
  method: LoginMethod
  email: string
  /** The page to open on this device. */
  url: string | null
  /** The last failure, worded; the sheet shows it and stays where it was. */
  error: string | null
  /** The account after a successful sign-in (`null` = signed in, no e-mail known). */
  account: string | null
}

/** `booting` until the relay says whether this browser is paired. */
type BootState = 'booting' | 'ready' | 'unpaired' | 'error'

export interface State {
  boot: BootState
  device: RemoteDevice | null
  link: SocketState
  desktops: readonly RemoteDesktop[]
  /** By desktop id. */
  workspaces: Readonly<Record<string, WorkspaceList>>
  /** By `desktopId/workspaceId`. */
  sessions: Readonly<Record<string, SessionList>>
  /** By `conversationKey`. */
  conversations: Readonly<Record<string, ConversationEntry>>
  route: Route
  /** The tab is in the foreground. */
  visible: boolean
  language: LanguageSetting
  theme: ThemeSetting
  locale: Locale
  themeKind: ThemeKind
  notifications: NotificationsState
  /** Offer to turn notifications on (right after pairing). */
  notifyPrompt: boolean
  usage: UsageState | null
  login: LoginState | null
  /** The MCP manager of a conversation. */
  mcp: { scope: ConversationScope; conversationId: string } | null
  /** "Sign out of Claude?" on this desktop. */
  logoutAsk: ConversationScope | null
  /** By `workspaceKey`; absent = not read yet. */
  favoriteCommands: Readonly<Record<string, readonly ClaudeFavoriteCommand[]>>
  /** Send the computer's editor context (open file and selection) with each message. */
  autoContext: boolean
  toasts: readonly Toast[]
}

/** The id of a conversation is only unique on its desktop and workspace. */
export const conversationKey = (desktopId: string, workspaceId: string, conversationId: string): string =>
  [desktopId, workspaceId, conversationId].map(encodeURIComponent).join('/')

export const workspaceKey = (desktopId: string, workspaceId: string): string =>
  [desktopId, workspaceId].map(encodeURIComponent).join('/')

export const NO_WORKSPACES: readonly RemoteWorkspace[] = []

function storage(): Storage | null {
  try {
    return globalThis.localStorage
  } catch {
    return null
  }
}

function systemPrefersLight(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: light)').matches
}

export function initialState(): State {
  const store = storage()
  const language = store ? readLanguage(store) : 'system'
  const theme = store ? readTheme(store) : 'system'
  return {
    boot: 'booting',
    device: null,
    link: 'closed',
    desktops: [],
    workspaces: {},
    sessions: {},
    conversations: {},
    route: parseRoute(location.pathname, location.hash),
    visible: typeof document === 'undefined' || document.visibilityState !== 'hidden',
    language,
    theme,
    locale: getLocale(),
    themeKind: themeKindOf(theme, systemPrefersLight()),
    notifications: { support: 'unsupported', permission: 'unsupported', subscribed: false, busy: false },
    notifyPrompt: false,
    usage: null,
    login: null,
    mcp: null,
    logoutAsk: null,
    favoriteCommands: {},
    autoContext: store ? readFlag(store, STORAGE_KEYS.autoContext) : false,
    toasts: []
  }
}

export const useStore = create<State>()(subscribeWithSelector(() => initialState()))

export const get = useStore.getState
export const set = useStore.setState

export const selectWorkspace =
  (desktopId: string, workspaceId: string) =>
  (s: State): RemoteWorkspace | undefined =>
    s.workspaces[desktopId]?.list.find((w) => w.id === workspaceId)

export const selectEntry =
  (key: string) =>
  (s: State): ConversationEntry | undefined =>
    s.conversations[key]

/** Is this desktop reachable now? A desktop the relay does not list counts as away. */
export const selectOnline =
  (desktopId: string) =>
  (s: State): boolean =>
    s.desktops.some((d) => d.id === desktopId && d.online)
