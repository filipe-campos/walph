import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { t as translate } from '@shared/i18n'
import { loadStep, type ClaudeConversation } from '@shared/claude/conversation'
import { AgentsStrip } from '@ui/claude/AgentsStrip'
import { ClaudeHostContext } from '@ui/claude/claudeHost'
import { ConversationBanner, LoadingNote, type BannerActions } from '@ui/claude/ConversationNotices'
import { RateLimitBanner } from '@ui/claude/RateLimitBanner'
import { SessionHistory } from '@ui/claude/SessionHistory'
import { Timeline } from '@ui/claude/Timeline'
import { contextLevel } from '@ui/claude/lib/claudeFormat'
import { rateLimitKey } from '@ui/claude/lib/claudeRateLimit'
import { Button } from '@ui/components/Button'
import { DropdownMenu } from '@ui/components/DropdownMenu'
import { Icon } from '@ui/components/Icon'
import { IconButton } from '@ui/components/IconButton'
import { useT } from '@ui/host'
import { openLogin } from '../accountActions'
import { closeSession, listSessions, openSession, renameSession, toggleFavorite } from '../conversationCommands'
import { loadEarlier, resyncConversations, watchConversation } from '../conversationSync'
import { webClaudeHost } from '../hosts'
import { parentRoute } from '../lib/route'
import { retryLastPrompt } from '../promptActions'
import { navigate } from '../routerActions'
import { conversationKey, selectEntry, selectOnline, selectWorkspace, useStore, type ConversationScope } from '../store'
import { notify } from '../toasts'
import { ConfirmModal } from './ConfirmModal'
import { FavoriteCommands } from './FavoriteCommands'
import { Header } from './Header'
import { RenameModal } from './RenameModal'
import { RouteLink } from './RouteLink'
import { StatusDot } from '@ui/components/StatusDot'
import { sessionMenu } from './sessionMenu'
import { WebPrompt } from './WebPrompt'

const EARLIER_THRESHOLD_PX = 120

/** After older messages are put on top, keeps what the person was reading where it was. */
function useKeepScrollOnPrepend(paneRef: React.RefObject<HTMLDivElement | null>, firstUuid: string | undefined) {
  const before = useRef<{ uuid: string | undefined; height: number; top: number } | null>(null)
  useLayoutEffect(() => {
    const snapshot = before.current
    before.current = null
    const list = paneRef.current?.querySelector<HTMLElement>('.claude-timeline')
    if (snapshot && list && snapshot.uuid !== firstUuid)
      list.scrollTop = snapshot.top + (list.scrollHeight - snapshot.height)
  }, [firstUuid, paneRef])
  return (): void => {
    const list = paneRef.current?.querySelector<HTMLElement>('.claude-timeline')
    if (list) before.current = { uuid: firstUuid, height: list.scrollHeight, top: list.scrollTop }
  }
}

function View({
  scope,
  conversationId,
  conversation,
  hasMore,
  loadingMore,
  online,
  history
}: {
  scope: ConversationScope
  conversationId: string
  conversation: ClaudeConversation
  hasMore: boolean
  loadingMore: boolean
  online: boolean
  /** The previous-sessions panel, over the conversation while it is open. */
  history: React.ReactNode
}) {
  const t = useT()
  const m = t.web.conversation
  const paneRef = useRef<HTMLDivElement>(null)
  const remember = useKeepScrollOnPrepend(paneRef, conversation.messages[0]?.uuid)
  const actions = useMemo<BannerActions>(
    () => ({
      login: () => openLogin(scope),
      newConversation: () => void openSession(scope, {}),
      retry: () => retryLastPrompt(scope, conversationId),
      remote: true
    }),
    [scope, conversationId]
  )
  const earlier = (): void => {
    remember()
    void loadEarlier(scope.desktopId, scope.workspaceId, conversationId)
  }
  return (
    <div className="claude-panel">
      <div className="claude-body">
        {history}
        <div
          className="claude-pane"
          ref={paneRef}
          // The list scrolls inside the pane: reaching its top asks for the page before.
          onScrollCapture={(e) => {
            const el = e.target as HTMLElement
            if (
              hasMore &&
              !loadingMore &&
              el.classList.contains('claude-timeline') &&
              el.scrollTop < EARLIER_THRESHOLD_PX
            )
              earlier()
          }}
        >
          {hasMore && (
            <Button
              size="sm"
              variant="ghost"
              className="earlier-button"
              busy={loadingMore}
              data-testid="load-earlier"
              onClick={earlier}
            >
              {loadingMore ? m.loadingEarlier : m.loadEarlier}
            </Button>
          )}
          <Timeline conversation={conversation} active />
          <ConversationBanner conversation={conversation} actions={actions} />
          <LoadingNote conversation={conversation} />
          <AgentsStrip conversation={conversation} active />
          <FavoriteCommands
            desktopId={scope.desktopId}
            workspaceId={scope.workspaceId}
            conversationId={conversationId}
            commands={conversation.commands}
          />
          {conversation.rateLimit && (
            <RateLimitBanner key={rateLimitKey(conversation.rateLimit)} limit={conversation.rateLimit} />
          )}
          <WebPrompt
            desktopId={scope.desktopId}
            workspaceId={scope.workspaceId}
            conversationId={conversationId}
            commands={conversation.commands}
            suggestion={conversation.suggestion}
            working={conversation.status === 'working'}
            loading={loadStep(conversation) !== null}
            offline={!online}
          />
        </div>
      </div>
    </div>
  )
}

export function ConversationPage({
  desktopId,
  workspaceId,
  conversationId
}: {
  desktopId: string
  workspaceId: string
  conversationId: string
}) {
  const t = useT()
  const m = t.web.conversation
  const scope = useMemo(() => ({ desktopId, workspaceId }), [desktopId, workspaceId])
  const key = conversationKey(desktopId, workspaceId, conversationId)
  const entry = useStore(selectEntry(key))
  const online = useStore(selectOnline(desktopId))
  const workspace = useStore(selectWorkspace(desktopId, workspaceId))
  const root = workspace?.root ?? null
  const allowBypassPermissions = workspace?.allowBypassPermissions ?? false
  const host = useMemo(
    () => webClaudeHost(scope, { root, allowBypassPermissions }),
    [scope, root, allowBypassPermissions]
  )
  const [dialog, setDialog] = useState<'rename' | 'close' | null>(null)
  const [opening, setOpening] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const loadHistory = useCallback(() => listSessions(scope), [scope])

  useEffect(() => watchConversation(desktopId, workspaceId, conversationId), [desktopId, workspaceId, conversationId])

  // A link to a session the desktop no longer has (it restarted, or it was closed): the workspace is the next best.
  const gone = entry?.failure === 'gone'
  useEffect(() => {
    if (!gone) return
    notify(translate().web.conversation.gone, 'error')
    navigate(parentRoute({ name: 'conversation', desktopId, workspaceId, conversationId }), { replace: true })
  }, [gone, desktopId, workspaceId, conversationId])

  const conversation = entry?.conversation ?? null
  const title = conversation?.title || m.untitled
  const level = contextLevel(conversation?.context ?? null)
  const resume = (sessionId: string): void => {
    // A session that is already open is shown, not opened a second time (the desktop refuses to resume it twice).
    const live = workspace?.conversations.find((c) => c.sessionId === sessionId)
    if (live) navigate({ name: 'conversation', ...scope, conversationId: live.id })
    else void openSession(scope, { resume: sessionId })
  }
  const menu = conversation
    ? sessionMenu(t, scope, conversationId, conversation, historyOpen, {
        rename: () => setDialog('rename'),
        close: () => setDialog('close'),
        toggleHistory: () => setHistoryOpen(!historyOpen),
        startNew: () => {
          setOpening(true)
          void openSession(scope, {}).finally(() => setOpening(false))
        }
      })
    : []

  return (
    <>
      <Header
        title={title}
        titleTestId="conversation-title"
        subtitle={workspace?.name}
        back
        leading={conversation && <StatusDot status={conversation.agentStatus} />}
        actions={
          conversation && (
            <>
              <IconButton
                glyph="star"
                label={conversation.favorite ? m.menu.unfavorite : m.menu.favorite}
                pressed={conversation.favorite}
                active={conversation.favorite}
                disabled={conversation.sessionId === null}
                data-testid="favorite-toggle"
                onClick={() => toggleFavorite(scope, conversationId)}
              />
              <DropdownMenu
                label={
                  level !== 'ok' && conversation.context
                    ? t.claude.panel.moreActionsContext(Math.round(conversation.context.percentage))
                    : t.web.nav.menu
                }
                className={level === 'ok' ? 'claude-more' : `claude-more context-${level}`}
                icon={<Icon name="more" />}
                items={menu}
                disabled={opening}
              />
            </>
          )
        }
      />
      {!online && (
        <div className="claude-banner offline-banner" role="status" data-testid="desktop-offline">
          <div className="claude-banner-text">
            <i className="codicon codicon-info" />
            <span>{m.desktopOffline}</span>
          </div>
        </div>
      )}
      {online && entry?.stale && (
        <div className="claude-banner offline-banner" role="status" data-testid="conversation-stale">
          <div className="claude-banner-text">
            <i className="codicon codicon-info" />
            <span>{m.stale}</span>
          </div>
        </div>
      )}
      {conversation && entry ? (
        <ClaudeHostContext.Provider value={host}>
          <View
            scope={scope}
            conversationId={conversationId}
            conversation={conversation}
            hasMore={entry.hasMore}
            loadingMore={entry.loadingMore}
            online={online}
            history={
              historyOpen ? (
                <SessionHistory load={loadHistory} onResume={resume} onClose={() => setHistoryOpen(false)} />
              ) : null
            }
          />
        </ClaudeHostContext.Provider>
      ) : (
        <div className="page-body">
          {entry?.status === 'error' && !gone ? (
            <div className="empty" role="alert">
              <p>{m.loadFailed}</p>
              <Button onClick={() => resyncConversations(desktopId)}>{t.common.retry}</Button>
              <RouteLink
                className="button button-ghost"
                route={parentRoute({ name: 'conversation', desktopId, workspaceId, conversationId })}
              >
                {m.goToWorkspace}
              </RouteLink>
            </div>
          ) : (
            <p className="muted" role="status" data-testid="conversation-loading">
              {online ? m.loading : m.desktopOffline}
            </p>
          )}
        </div>
      )}
      {dialog === 'rename' && conversation && (
        <RenameModal
          initial={conversation.userTitle ?? ''}
          onSave={(next) => renameSession(scope, conversationId, next)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'close' && (
        <ConfirmModal
          title={m.closeTitle}
          text={m.closeText}
          action={m.closeAction}
          onConfirm={() => void closeSession(scope, conversationId)}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  )
}
