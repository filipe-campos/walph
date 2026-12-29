// A desktop as the relay sees it: registers, says hello, answers the RPC calls with canned data (recording them) and
// pushes events on demand. The specs read `calls` and change `state` to drive the web app under test.
import { expect } from '@playwright/test'
import { WebSocket } from 'ws'
import type { ClaudeConversation } from '@shared/claude/conversation'
import { isRecord } from '@shared/guards'
import { REMOTE_PROTOCOL_VERSION, REMOTE_SOCKET_PATHS } from '@shared/remote/protocol'
import type { PairingResponse, RegisterDesktopResponse } from '@shared/remote/http'
import type { ClaudeFavoriteCommand } from '@shared/favoriteCommands'
import type { RemoteError, RemoteEvent, RemoteTarget, RemoteWorkspace } from '@shared/remote/types'
import type {
  ClaudeAuthStatus,
  ClaudeEvent,
  ClaudeMcpServer,
  ClaudeMessage,
  ClaudeModelOption,
  ClaudePermissionRequest,
  ClaudeSessionSummary,
  ClaudeSlashCommand,
  ClaudeUsageReport
} from '@shared/types'
import type { TestRelay } from './relay'

export const DESKTOP_NAME = 'Workstation'
export const WORKSPACE_ID = 'ws1'

export interface RpcCall {
  method: string
  args: unknown[]
}

export interface FakeDesktopState {
  workspaces: RemoteWorkspace[]
  /** By conversation id (every conversation belongs to the one workspace). */
  conversations: Record<string, ClaudeConversation>
  sessions: ClaudeSessionSummary[]
  favoriteCommands: ClaudeFavoriteCommand[]
  mcpServers: ClaudeMcpServer[]
  /** The Claude account of the computer. */
  account: ClaudeAuthStatus
}

export const LOGIN_URL = 'https://claude.example/login?code=true'
export const GOOD_CODE = 'good-code#state'
export const OAUTH_URL = 'https://auth.example/oauth?x=1'
export const PROJECT_FILES = ['README.md', 'src/auth.ts', 'src/lib/util.ts']
export const EXPORT_FILE = {
  fileName: 'demo-session.md',
  markdown: '# Fix the login bug\n\nI will look at the auth module.\n'
}

const MODELS: ClaudeModelOption[] = [
  { value: 'opus', displayName: 'Opus', description: '', efforts: ['low', 'medium', 'high'] },
  { value: 'sonnet', displayName: 'Sonnet', description: '', efforts: [] }
]

const COMMANDS: ClaudeSlashCommand[] = [
  { name: 'review', description: 'Review the code', argumentHint: '', scope: 'builtin' },
  { name: 'compact', description: 'Compact the conversation', argumentHint: '', scope: 'builtin' }
]

const TOOL_REQUEST: ClaudePermissionRequest = {
  kind: 'tool',
  requestId: 'p1',
  toolName: 'Bash',
  title: 'Claude wants to run npm test',
  input: { command: 'npm test' },
  canAlwaysAllow: true,
  canAllowInWorkspace: false
}

const QUESTION_REQUEST: ClaudePermissionRequest = {
  kind: 'question',
  requestId: 'q1',
  questions: [
    {
      id: 'a',
      header: 'Library',
      question: 'Which library should I use?',
      options: [
        { label: 'Zod', description: 'schema' },
        { label: 'Yup', description: 'schema' }
      ],
      multiSelect: false
    }
  ]
}

export const USER_TEXT = 'Fix the login bug'
export const ASSISTANT_TEXT = 'I will look at the auth module.'

const MESSAGES: ClaudeMessage[] = [
  {
    uuid: 'm1',
    role: 'user',
    blocks: [{ type: 'text', text: USER_TEXT }],
    parentToolUseId: null,
    checkpoint: true,
    timestamp: Date.UTC(2026, 0, 1, 12, 0)
  },
  {
    uuid: 'm2',
    role: 'assistant',
    blocks: [{ type: 'text', text: ASSISTANT_TEXT }],
    parentToolUseId: null,
    timestamp: Date.UTC(2026, 0, 1, 12, 1)
  }
]

// Written out instead of `createConversation`: that module imports `@shared/i18n`, which Playwright cannot resolve
// from a CommonJS file of packages/shared.
function conversation(
  id: string,
  init: {
    sessionId: string | null
    title: string
    messages?: ClaudeMessage[]
    permissions?: ClaudePermissionRequest[]
    unread?: number
  }
): ClaudeConversation {
  const permissions = init.permissions ?? []
  return {
    id,
    sessionId: init.sessionId,
    title: init.title,
    userTitle: null,
    autoTitle: init.title,
    favorite: false,
    status: 'idle',
    ready: true,
    mcpReady: true,
    account: null,
    model: 'opus',
    effort: 'medium',
    permissionMode: 'default',
    commands: COMMANDS,
    models: MODELS,
    messages: init.messages ?? [],
    streaming: [],
    queued: [],
    notes: [],
    lastTurnMs: null,
    turnStartedAt: null,
    waiting: [],
    permissions,
    context: null,
    costUsd: 0,
    error: null,
    agentStatus: permissions.length > 0 ? 'attention' : 'idle',
    background: [],
    unread: init.unread ?? 0,
    rateLimit: null,
    retry: null,
    suggestion: null,
    taskProgress: {},
    toolElapsed: {}
  }
}

function cannedState(): FakeDesktopState {
  return {
    workspaces: [
      {
        id: WORKSPACE_ID,
        name: 'demo',
        root: '/home/dev/demo',
        branch: 'main',
        live: true,
        allowBypassPermissions: false,
        status: 'attention',
        unread: 1,
        conversations: [
          {
            id: 'c1',
            sessionId: 's1',
            title: USER_TEXT,
            status: 'idle',
            agentStatus: 'attention',
            unread: 1,
            pending: 2,
            favorite: false
          }
        ]
      }
    ],
    conversations: {
      c1: conversation('c1', {
        sessionId: 's1',
        title: USER_TEXT,
        messages: MESSAGES,
        permissions: [TOOL_REQUEST, QUESTION_REQUEST],
        unread: 1
      })
    },
    sessions: [
      {
        sessionId: 'old1',
        title: 'Refactor billing',
        lastModified: Date.now() - 3_600_000,
        gitBranch: 'main',
        favorite: true
      },
      { sessionId: 'old2', title: 'Add CSV export', lastModified: Date.now() - 86_400_000, favorite: false }
    ],
    favoriteCommands: [{ name: 'review', icon: 'bolt' }],
    mcpServers: [
      {
        name: 'git',
        status: 'connected',
        scope: 'user',
        editable: true,
        tools: [{ name: 'log', description: 'Shows the log', readOnly: true, destructive: false }],
        config: { transport: 'stdio', command: 'npx', args: ['git-mcp'] }
      },
      { name: 'docs', status: 'needs-auth', scope: 'project', editable: true, tools: [] }
    ],
    account: { loggedIn: false }
  }
}

const USAGE: ClaudeUsageReport = {
  session: { costUsd: 0.12, apiDurationMs: 4_000, durationMs: 60_000, linesAdded: 3, linesRemoved: 1, models: [] },
  subscriptionType: 'max',
  rateLimitsAvailable: false,
  limits: [],
  extraUsage: null,
  account: null
}

class RpcFailure extends Error {
  constructor(readonly error: RemoteError) {
    super(error.message)
  }
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

export class FakeDesktop {
  state: FakeDesktopState = cannedState()
  /** Every RPC call received, in order. */
  readonly calls: RpcCall[] = []
  /** What the relay last asked this desktop to stream. */
  interest: RemoteTarget[] = []
  private socket: WebSocket | null = null
  private seq = 0
  private nextConversation = 2
  private nextMessage = 1
  private loginSeq = 0
  private loginId: string | null = null

  private constructor(
    private readonly relayUrl: string,
    readonly desktopId: string,
    private readonly token: string,
    readonly name: string
  ) {}

  /** Registers a desktop with the relay and connects it. */
  static async start(relay: Pick<TestRelay, 'url' | 'registrationToken'>, name = DESKTOP_NAME): Promise<FakeDesktop> {
    const response = await fetch(`${relay.url}/api/desktops`, {
      method: 'POST',
      headers: { authorization: `Bearer ${relay.registrationToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name })
    })
    if (response.status !== 200) throw new Error(`desktop registration failed: ${response.status}`)
    const { desktopId, token } = (await response.json()) as RegisterDesktopResponse
    const desktop = new FakeDesktop(relay.url, desktopId, token, name)
    await desktop.connect()
    return desktop
  }

  get connected(): boolean {
    return this.socket !== null
  }

  async connect(): Promise<void> {
    if (this.socket) return
    const socket = new WebSocket(`${this.relayUrl.replace(/^http/, 'ws')}${REMOTE_SOCKET_PATHS.desktop}`)
    this.socket = socket
    const welcomed = new Promise<void>((resolve, reject) => {
      socket.on('message', (data) => {
        const frame = this.receive(String(data))
        if (frame === 'welcome') resolve()
      })
      socket.once('error', reject)
      socket.once('close', (code) =>
        reject(new Error(`the relay closed the desktop socket (${code}) before the welcome`))
      )
    })
    socket.once('open', () =>
      this.send({
        t: 'hello',
        v: REMOTE_PROTOCOL_VERSION,
        token: this.token,
        name: this.name,
        appVersion: '1.0.0-e2e',
        platform: 'linux'
      })
    )
    socket.on('close', () => {
      if (this.socket === socket) this.socket = null
    })
    await welcomed
    this.emitWorkspaces()
  }

  /** The desktop goes offline: the relay tells the browsers. */
  async disconnect(): Promise<void> {
    const socket = this.socket
    if (!socket) return
    this.socket = null
    this.interest = []
    await new Promise<void>((resolve) => {
      socket.once('close', () => resolve())
      socket.close(1000)
    })
  }

  async reconnect(): Promise<void> {
    await this.disconnect()
    await this.connect()
  }

  /** Canned state again, no recorded calls, connected: what each test starts from. */
  async reset(): Promise<void> {
    this.state = cannedState()
    this.calls.length = 0
    this.interest = []
    this.nextConversation = 2
    this.loginSeq = 0
    this.loginId = null
    await this.connect()
  }

  async stop(): Promise<void> {
    await this.disconnect()
  }

  async pairingUrl(): Promise<{ code: string; url: string }> {
    const response = await fetch(`${this.relayUrl}/api/pairings`, {
      method: 'POST',
      headers: { authorization: `Bearer ${this.token}` }
    })
    if (response.status !== 200) throw new Error(`pairing code request failed: ${response.status}`)
    const { code, url } = (await response.json()) as PairingResponse
    return { code, url }
  }

  emit(event: RemoteEvent): void {
    this.send({ t: 'event', seq: ++this.seq, event })
  }

  emitClaude(workspaceId: string, event: ClaudeEvent): void {
    this.emit({ type: 'claude', workspaceId, event })
  }

  emitWorkspaces(): void {
    this.emit({ type: 'workspaces', workspaces: this.state.workspaces })
  }

  callsOf(method: string): RpcCall[] {
    return this.calls.filter((call) => call.method === method)
  }

  /** Waits (polling) for a call of `method` whose arguments satisfy `matches`, and returns it. */
  async waitForCall(method: string, matches: (args: unknown[]) => boolean = () => true): Promise<RpcCall> {
    const find = (): RpcCall | undefined => this.calls.find((call) => call.method === method && matches(call.args))
    await expect.poll(() => find() !== undefined, { message: `the desktop never received ${method}` }).toBe(true)
    const call = find()
    if (!call) throw new Error(`the call to ${method} disappeared`)
    return call
  }

  private send(frame: unknown): void {
    this.socket?.send(JSON.stringify(frame))
  }

  private receive(raw: string): 'welcome' | null {
    let frame: unknown
    try {
      frame = JSON.parse(raw)
    } catch {
      return null
    }
    if (!isRecord(frame)) return null
    switch (frame.t) {
      case 'welcome':
        return 'welcome'
      case 'ping':
        this.send({ t: 'pong' })
        return null
      case 'interest':
        this.interest = Array.isArray(frame.targets) ? (frame.targets as RemoteTarget[]) : []
        return null
      case 'rpc':
        this.answer(text(frame.rpcId), text(frame.method), Array.isArray(frame.args) ? frame.args : [])
        return null
      default:
        return null
    }
  }

  private answer(rpcId: string, method: string, args: unknown[]): void {
    this.calls.push({ method, args })
    try {
      const value = this.handle(method, args)
      this.send({ t: 'result', rpcId, ok: true, value: value ?? null })
    } catch (err) {
      const error: RemoteError =
        err instanceof RpcFailure ? err.error : { code: 'unexpected', message: err instanceof Error ? err.message : '' }
      this.send({ t: 'result', rpcId, ok: false, error })
    }
  }

  private workspace(): RemoteWorkspace {
    const ws = this.state.workspaces[0]
    if (!ws) throw new RpcFailure({ code: 'workspaceGone', message: 'no workspace' })
    return ws
  }

  private conversationOf(id: unknown): ClaudeConversation {
    const conv = this.state.conversations[text(id)]
    if (!conv)
      throw new RpcFailure({ code: 'conversationGone', message: 'This session is no longer open on the computer.' })
    return conv
  }

  /** Keeps the workspace line of a conversation in line with its state, as the real desktop's summary is. */
  private syncSummary(conv: ClaudeConversation): void {
    const ws = this.workspace()
    ws.conversations = ws.conversations.map((summary) =>
      summary.id === conv.id
        ? {
            ...summary,
            title: conv.title,
            favorite: conv.favorite,
            unread: conv.unread,
            pending: conv.permissions.length,
            agentStatus: conv.agentStatus
          }
        : summary
    )
    ws.unread = ws.conversations.reduce((sum, c) => sum + c.unread, 0)
  }

  private handle(method: string, args: unknown[]): unknown {
    const [, conversationId] = args
    switch (method) {
      case 'workspaces':
        return this.state.workspaces
      case 'snapshot':
        return { conversation: this.conversationOf(conversationId), hasMore: false }
      case 'history':
        return { messages: [], hasMore: false }
      case 'sessions':
        return this.state.sessions
      case 'favoriteCommands':
        return this.state.favoriteCommands
      case 'setFavoriteCommands':
        this.state.favoriteCommands = Array.isArray(args[1]) ? (args[1] as ClaudeFavoriteCommand[]) : []
        return this.state.favoriteCommands
      case 'projectFiles':
        return { files: PROJECT_FILES, truncated: false }
      case 'exportMarkdown':
        this.conversationOf(conversationId)
        return EXPORT_FILE
      case 'rewind':
        return this.rewind(conversationId, args[2], args[3])
      case 'authStatus':
        return this.state.account
      case 'logout':
        this.state.account = { loggedIn: false }
        return null
      case 'loginStart':
        this.loginId = `login-${++this.loginSeq}`
        return { loginId: this.loginId, url: LOGIN_URL }
      case 'loginSubmitCode':
        if (args[1] !== this.loginId) throw new RpcFailure({ code: 'user', message: 'No sign-in is running' })
        if (args[2] !== GOOD_CODE) throw new RpcFailure({ code: 'user', message: 'Invalid code' })
        this.state.account = { loggedIn: true, email: 'dev@example.com' }
        this.loginId = null
        return null
      case 'loginCancel':
        if (args[1] === this.loginId) this.loginId = null
        return null
      case 'mcpStatus':
        return this.state.mcpServers
      case 'mcpToggle':
      case 'mcpReconnect':
      case 'mcpAuthenticate':
      case 'mcpSubmitCallback':
      case 'mcpClearAuth':
      case 'mcpAdd':
      case 'mcpRemove':
        return this.mcp(method, args)
      case 'commands':
        return this.conversationOf(conversationId).commands
      case 'contextUsage':
        return null
      case 'usage':
        return USAGE
      case 'open':
        return this.open(args[1])
      case 'close': {
        const conv = this.conversationOf(conversationId)
        delete this.state.conversations[conv.id]
        this.workspace().conversations = this.workspace().conversations.filter((c) => c.id !== conv.id)
        this.emit({ type: 'conversationRemoved', workspaceId: WORKSPACE_ID, conversationId: conv.id })
        this.emitWorkspaces()
        return null
      }
      case 'fork':
        return 'forked-session'
      case 'send':
        this.conversationOf(conversationId)
        return `sent-${this.nextMessage++}`
      case 'respond': {
        const conv = this.conversationOf(conversationId)
        conv.permissions = conv.permissions.filter((p) => p.requestId !== args[2])
        conv.agentStatus = conv.permissions.length > 0 ? 'attention' : 'idle'
        this.syncSummary(conv)
        return true
      }
      case 'markRead': {
        const conv = this.conversationOf(conversationId)
        conv.unread = 0
        this.syncSummary(conv)
        this.emitClaude(WORKSPACE_ID, { type: 'sessionStatus', id: conv.id, status: conv.agentStatus, unread: 0 })
        this.emitWorkspaces()
        return null
      }
      case 'setPermissionMode': {
        const conv = this.conversationOf(conversationId)
        const mode = args[2] as ClaudeConversation['permissionMode']
        conv.permissionMode = mode
        this.emitClaude(WORKSPACE_ID, { type: 'permissionMode', id: conv.id, mode })
        return null
      }
      case 'setModel': {
        const conv = this.conversationOf(conversationId)
        conv.model = text(args[2])
        this.emitClaude(WORKSPACE_ID, { type: 'controls', id: conv.id, model: conv.model, effort: conv.effort })
        return null
      }
      case 'setEffort': {
        const conv = this.conversationOf(conversationId)
        conv.effort = (args[2] as ClaudeConversation['effort'] | undefined) ?? null
        this.emitClaude(WORKSPACE_ID, { type: 'controls', id: conv.id, model: conv.model, effort: conv.effort })
        return null
      }
      case 'setSessionMeta': {
        const patch = isRecord(args[2]) ? args[2] : {}
        const conv = Object.values(this.state.conversations).find((c) => c.sessionId === args[1])
        const session = this.state.sessions.find((s) => s.sessionId === args[1])
        if (typeof patch.favorite === 'boolean') {
          if (conv) conv.favorite = patch.favorite
          if (session) session.favorite = patch.favorite
        }
        if (conv) {
          const userTitle = typeof patch.title === 'string' ? patch.title : conv.userTitle
          this.emitClaude(WORKSPACE_ID, { type: 'sessionMeta', id: conv.id, favorite: conv.favorite, userTitle })
          this.syncSummary(conv)
        }
        return null
      }
      case 'interrupt':
      case 'stopTask':
        return null
      default:
        throw new RpcFailure({ code: 'badRequest', message: 'unknown' })
    }
  }

  private rewind(conversationId: unknown, messageUuid: unknown, what: unknown): { filesChanged: string[] } {
    const conv = this.conversationOf(conversationId)
    const { code, conversation: rewindConversation } = isRecord(what) ? what : { code: false, conversation: false }
    if (rewindConversation) {
      conv.messages = conv.messages.slice(
        0,
        Math.max(
          0,
          conv.messages.findIndex((m) => m.uuid === messageUuid)
        )
      )
      this.emitClaude(WORKSPACE_ID, { type: 'rewound', id: conv.id, fromUuid: text(messageUuid) })
    }
    return { filesChanged: code ? ['src/auth.ts'] : [] }
  }

  private mcp(method: string, args: unknown[]): unknown {
    const servers = this.state.mcpServers
    const name = text(args[2])
    const server = servers.find((s) => s.name === name)
    switch (method) {
      case 'mcpToggle':
        if (server) server.status = args[3] ? 'connected' : 'disabled'
        return servers
      case 'mcpReconnect':
      case 'mcpSubmitCallback':
        if (server) server.status = 'connected'
        return servers
      case 'mcpClearAuth':
        if (server) server.status = 'needs-auth'
        return servers
      case 'mcpAuthenticate':
        // The computer does not open its own browser for a remote device: the page comes back for the device.
        return { authUrl: OAUTH_URL, awaitingCallback: true }
      case 'mcpAdd': {
        const input = isRecord(args[2]) ? args[2] : {}
        servers.push({
          name: text(input.name),
          status: 'connected',
          scope: text(input.scope),
          editable: true,
          tools: []
        })
        return servers
      }
      default:
        this.state.mcpServers = servers.filter((s) => s.name !== name)
        return this.state.mcpServers
    }
  }

  private open(options: unknown): { conversationId: string; sessionId: string | null } {
    const resume = isRecord(options) && typeof options.resume === 'string' ? options.resume : null
    const session = resume ? this.state.sessions.find((s) => s.sessionId === resume) : undefined
    const id = `c${this.nextConversation++}`
    const conv = conversation(id, { sessionId: resume, title: session?.title ?? 'New session' })
    if (isRecord(options)) {
      if (typeof options.permissionMode === 'string')
        conv.permissionMode = options.permissionMode as ClaudeConversation['permissionMode']
      if (typeof options.model === 'string') conv.model = options.model
      if (typeof options.effort === 'string') conv.effort = options.effort as ClaudeConversation['effort']
    }
    this.state.conversations[id] = conv
    this.workspace().conversations.push({
      id,
      sessionId: resume,
      title: conv.title,
      status: 'idle',
      agentStatus: 'idle',
      unread: 0,
      pending: 0,
      favorite: session?.favorite ?? false
    })
    this.emitWorkspaces()
    return { conversationId: id, sessionId: resume }
  }
}
