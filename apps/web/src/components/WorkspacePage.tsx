import { useEffect, useState } from 'react'
import type { RemoteConversationSummary } from '@shared/remote/types'
import type { ClaudeSessionSummary } from '@shared/types'
import { useT } from '@ui/host'
import { Button } from '@ui/components/Button'
import { Icon } from '@ui/components/Icon'
import { IconButton } from '@ui/components/IconButton'
import { favoritesFirst } from '@ui/claude/lib/claudeSessions'
import { openSession } from '../conversationCommands'
import { loadSessions, setSessionFavorite } from '../desktopActions'
import { relativeTime } from '@ui/lib/relativeTime'
import { HOME } from '../lib/route'
import { selectOnline, selectWorkspace, useStore, workspaceKey } from '../store'
import { Header } from './Header'
import { RouteLink } from './RouteLink'
import { StatusDot } from '@ui/components/StatusDot'

function LiveRow({
  desktopId,
  workspaceId,
  conversation
}: {
  desktopId: string
  workspaceId: string
  conversation: RemoteConversationSummary
}) {
  const t = useT()
  const m = t.web.home
  const title = conversation.title || t.web.conversation.untitled
  return (
    <RouteLink
      className="row"
      route={{ name: 'conversation', desktopId, workspaceId, conversationId: conversation.id }}
      data-testid="live-session"
      data-conversation-id={conversation.id}
    >
      <StatusDot status={conversation.agentStatus} />
      <span className="row-main">
        <span className="row-title ellipsis">{title}</span>
      </span>
      {conversation.favorite && <Icon name="star" className="row-star" />}
      {conversation.pending > 0 && (
        <span className="badge badge-attention" aria-label={m.pending(conversation.pending)}>
          {conversation.pending}
        </span>
      )}
      {conversation.unread > 0 && (
        <span className="badge badge-unread" aria-label={m.unread(conversation.unread)}>
          {conversation.unread}
        </span>
      )}
      <i className="codicon codicon-chevron-right row-chevron" aria-hidden />
    </RouteLink>
  )
}

function PreviousRow({
  session,
  busy,
  onResume,
  onFavorite
}: {
  session: ClaudeSessionSummary
  busy: boolean
  onResume: () => void
  onFavorite: () => void
}) {
  const t = useT()
  const m = t.web.workspace
  const title = session.title || t.claude.history.untitled
  return (
    <div className="row row-split" data-testid="previous-session" data-session-id={session.sessionId}>
      <button type="button" className="row-button" aria-label={m.resume(title)} aria-busy={busy} onClick={onResume}>
        <span className="row-main">
          <span className="row-title ellipsis">{title}</span>
          <span className="row-meta muted">
            <span>{busy ? m.opening : relativeTime(session.lastModified)}</span>
            {session.gitBranch && <span className="mono ellipsis">{session.gitBranch}</span>}
          </span>
        </span>
      </button>
      <IconButton
        glyph="star"
        label={session.favorite ? m.unfavorite : m.favorite}
        pressed={session.favorite}
        active={session.favorite}
        onClick={onFavorite}
      />
    </div>
  )
}

export function WorkspacePage({ desktopId, workspaceId }: { desktopId: string; workspaceId: string }) {
  const t = useT()
  const m = t.web.workspace
  const workspace = useStore(selectWorkspace(desktopId, workspaceId))
  const loaded = useStore((s) => s.workspaces[desktopId]?.status)
  const online = useStore(selectOnline(desktopId))
  const linkOpen = useStore((s) => s.link === 'open')
  const sessions = useStore((s) => s.sessions[workspaceKey(desktopId, workspaceId)])
  const [opening, setOpening] = useState<string | 'new' | null>(null)

  useEffect(() => {
    if (online && linkOpen) void loadSessions(desktopId, workspaceId)
  }, [desktopId, workspaceId, online, linkOpen])

  const scope = { desktopId, workspaceId }
  const open = (id: string, options: Parameters<typeof openSession>[1]): void => {
    if (opening) return
    setOpening(id)
    void openSession(scope, options).finally(() => setOpening(null))
  }

  const liveSessionIds = new Set(workspace?.conversations.map((c) => c.sessionId))
  const previous = favoritesFirst((sessions?.list ?? []).filter((s) => !liveSessionIds.has(s.sessionId)))

  if (!workspace) {
    const gone = loaded === 'ready'
    return (
      <>
        <Header title={m.live} back />
        <div className="page-body">
          <p className="muted" data-testid="workspace-gone">
            {gone ? m.gone : t.common.loading}
          </p>
          {gone && (
            <RouteLink className="button button-secondary" route={HOME}>
              {m.backHome}
            </RouteLink>
          )}
        </div>
      </>
    )
  }

  return (
    <>
      <Header
        title={workspace.name}
        subtitle={
          workspace.branch && (
            <span className="mono">
              <Icon name="branch" /> {workspace.branch}
            </span>
          )
        }
        back
      />
      <div className="page-body">
        <Button
          variant="primary"
          icon="plus"
          className="block-button"
          busy={opening === 'new'}
          disabled={!online}
          data-testid="new-session"
          onClick={() => open('new', {})}
        >
          {opening === 'new' ? m.opening : m.newSession}
        </Button>

        <section className="section" aria-label={m.live}>
          <h2 className="section-title">{m.live}</h2>
          {workspace.conversations.length === 0 ? (
            <p className="muted card-note">{m.noLive}</p>
          ) : (
            <div className="rows">
              {workspace.conversations.map((conversation) => (
                <LiveRow
                  key={conversation.id}
                  desktopId={desktopId}
                  workspaceId={workspaceId}
                  conversation={conversation}
                />
              ))}
            </div>
          )}
        </section>

        <section className="section" aria-label={m.previous}>
          <h2 className="section-title">{m.previous}</h2>
          {!sessions || (sessions.status === 'loading' && sessions.list.length === 0) ? (
            <p className="muted card-note">{t.common.loading}</p>
          ) : sessions.status === 'error' && sessions.list.length === 0 ? (
            <p className="muted card-note">{m.loadFailed}</p>
          ) : previous.length === 0 ? (
            <p className="muted card-note">{m.noPrevious}</p>
          ) : (
            <div className="rows">
              {previous.map((session) => (
                <PreviousRow
                  key={session.sessionId}
                  session={session}
                  busy={opening === session.sessionId}
                  onResume={() => open(session.sessionId, { resume: session.sessionId })}
                  onFavorite={() =>
                    void setSessionFavorite(desktopId, workspaceId, session.sessionId, !session.favorite)
                  }
                />
              ))}
            </div>
          )}
        </section>
      </div>
    </>
  )
}
