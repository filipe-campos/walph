import { LOAD_STEP_TEXT, loadStep, type ClaudeConversation } from '@shared/claude/conversation'
import { Button } from '../components/Button'
import { useT } from '../host'

/** What the banner's buttons do; each app answers with its own flow. */
export interface BannerActions {
  /** Sign-in flow, offered on an authentication error. */
  login: () => void
  newConversation: () => void
  /** Repeats the user's last message. */
  retry: () => void
  /** A restored tab that failed to wake up. */
  retryWake?: () => void
  startFresh?: () => void
  /** The sign-in is done on another device than the one running Claude, so the text does not mention a terminal. */
  remote?: boolean
}

/**
 * Conversation error: without login it explains and offers to sign in; an ended conversation offers to open another.
 */
export function ConversationBanner({
  conversation,
  actions
}: {
  conversation: ClaudeConversation
  actions: BannerActions
}) {
  const { error, status } = conversation
  const t = useT()
  const m = t.claude.conversationPane
  if (conversation.dormant && conversation.wakeState === 'failed' && actions.retryWake) {
    return (
      <div className="claude-banner" role="alert">
        <div className="claude-banner-text">
          <i className="codicon codicon-error" />
          <span>{m.wakeFailed}</span>
        </div>
        <div className="claude-card-actions">
          <Button onClick={actions.retryWake}>{t.common.retry}</Button>
          {actions.startFresh && <Button onClick={actions.startFresh}>{m.newConversation}</Button>}
        </div>
      </div>
    )
  }
  if (error?.code === 'auth') {
    return (
      <div className="claude-banner" role="alert" data-testid="auth-banner">
        <div className="claude-banner-text">
          <i className="codicon codicon-account" />
          {actions.remote ? (
            <span>{m.authRemote}</span>
          ) : (
            <span>
              {m.authBefore}
              <code>claude auth login</code>
              {m.authAfter}
            </span>
          )}
        </div>
        <div className="claude-card-actions">
          <Button variant="primary" data-testid="banner-login" onClick={actions.login}>
            {m.login}
          </Button>
          <Button onClick={actions.newConversation}>{m.newConversation}</Button>
        </div>
      </div>
    )
  }
  if (error?.code === 'executable') {
    return (
      <div className="claude-banner" role="alert">
        <div className="claude-banner-text">
          <i className="codicon codicon-error" />
          <span>{error.message}</span>
        </div>
      </div>
    )
  }
  // Conversation failure (process crashed, CLI error): the error text and the option to retry the last request.
  if (error && status !== 'closed' && status !== 'working') {
    return (
      <div className="claude-banner" role="alert">
        <div className="claude-banner-text">
          <i className="codicon codicon-error" />
          <span>{error.message}</span>
        </div>
        <div className="claude-card-actions">
          <Button data-testid="banner-retry" onClick={actions.retry}>
            {t.common.retry}
          </Button>
        </div>
      </div>
    )
  }
  if (status === 'closed') {
    return (
      <div className="claude-banner" role="status" data-testid="closed-banner">
        <div className="claude-banner-text">
          <i className="codicon codicon-info" />
          <span>{error ? error.message : m.closed}</span>
        </div>
        <div className="claude-card-actions">
          <Button data-testid="banner-new" onClick={actions.newConversation}>
            {m.newConversation}
          </Button>
        </div>
      </div>
    )
  }
  return null
}

/**
 * Loading step (waking the tab, starting the session, connecting the MCPs) in place of a field that does not respond
 * yet.
 */
export function LoadingNote({ conversation }: { conversation: ClaudeConversation }) {
  useT()
  const step = loadStep(conversation)
  if (!step) return null
  return (
    <div className="claude-loading" role="status" data-testid="claude-loading" data-step={step}>
      <i className="codicon codicon-loading codicon-modifier-spin" aria-hidden />
      <span>{LOAD_STEP_TEXT[step]}</span>
    </div>
  )
}
