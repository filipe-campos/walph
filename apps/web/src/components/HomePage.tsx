import type { RemoteDesktop, RemoteWorkspace } from '@shared/remote/types'
import { useT } from '@ui/host'
import { Icon } from '@ui/components/Icon'
import { IconButton } from '@ui/components/IconButton'
import { relativeSentence } from '@ui/lib/relativeTime'
import { navigate } from '../routerActions'
import { useStore } from '../store'
import { Header } from './Header'
import { NotifyBanner } from './NotifyBanner'
import { RouteLink } from './RouteLink'
import { StatusDot } from '@ui/components/StatusDot'

const pendingOf = (workspace: RemoteWorkspace): number =>
  workspace.conversations.reduce((sum, conversation) => sum + conversation.pending, 0)

function WorkspaceRow({ desktopId, workspace }: { desktopId: string; workspace: RemoteWorkspace }) {
  const t = useT()
  const m = t.web.home
  const pending = pendingOf(workspace)
  return (
    <RouteLink
      className="row"
      route={{ name: 'workspace', desktopId, workspaceId: workspace.id }}
      data-testid="workspace-link"
      data-workspace-id={workspace.id}
      data-status={workspace.status}
    >
      <StatusDot status={workspace.status} />
      <span className="row-main">
        <span className="row-title mono ellipsis">{workspace.name}</span>
        <span className="row-meta muted">
          {workspace.branch && (
            <span className="row-branch mono ellipsis">
              <Icon name="branch" />
              {workspace.branch}
            </span>
          )}
          {workspace.live ? <span>{m.sessions(workspace.conversations.length)}</span> : <span>{m.dormant}</span>}
        </span>
      </span>
      {pending > 0 && (
        <span className="badge badge-attention" title={m.pending(pending)} aria-label={m.pending(pending)}>
          {pending}
        </span>
      )}
      {workspace.unread > 0 && (
        <span className="badge badge-unread" title={m.unread(workspace.unread)} aria-label={m.unread(workspace.unread)}>
          {workspace.unread}
        </span>
      )}
      <i className="codicon codicon-chevron-right row-chevron" aria-hidden />
    </RouteLink>
  )
}

function Workspaces({ desktop }: { desktop: RemoteDesktop }) {
  const t = useT()
  const m = t.web.home
  const entry = useStore((s) => s.workspaces[desktop.id])
  if (!desktop.online) return <p className="muted card-note">{m.offlineNote}</p>
  if (!entry || (entry.status === 'loading' && entry.list.length === 0)) {
    return <p className="muted card-note">{m.loading}</p>
  }
  if (entry.status === 'error' && entry.list.length === 0) return <p className="muted card-note">{m.loadFailed}</p>
  if (entry.list.length === 0) return <p className="muted card-note">{m.noWorkspaces}</p>
  return (
    <div className="rows">
      {entry.list.map((workspace) => (
        <WorkspaceRow key={workspace.id} desktopId={desktop.id} workspace={workspace} />
      ))}
    </div>
  )
}

function DesktopCard({ desktop }: { desktop: RemoteDesktop }) {
  const t = useT()
  const m = t.web.home
  return (
    <section className="card" data-testid="desktop" data-desktop-id={desktop.id}>
      <header className="card-header">
        <h2 className="card-title ellipsis">{desktop.name}</h2>
        <span
          className={`presence ${desktop.online ? 'online' : 'offline'}`}
          data-testid="desktop-status"
          data-online={desktop.online}
        >
          <span className="presence-dot" aria-hidden />
          {desktop.online ? m.online : m.offline}
        </span>
      </header>
      {!desktop.online && (
        <p className="card-meta muted">
          {desktop.lastSeenAt === null
            ? m.neverSeen
            : relativeSentence(desktop.lastSeenAt, { relative: m.lastSeen, onDate: m.lastSeenOn })}
        </p>
      )}
      <Workspaces desktop={desktop} />
    </section>
  )
}

export function HomePage() {
  const t = useT()
  const m = t.web.home
  const desktops = useStore((s) => s.desktops)
  return (
    <>
      <Header
        title={m.title}
        actions={
          <IconButton
            glyph="gear"
            label={t.web.nav.settings}
            data-testid="settings-link"
            onClick={() => navigate({ name: 'settings' })}
          />
        }
      />
      <div className="page-body">
        <NotifyBanner />
        {desktops.length === 0 ? (
          <div className="empty">
            <Icon name="terminal" className="empty-icon" />
            <h2 className="empty-title">{m.emptyTitle}</h2>
            <p className="muted">{m.emptyText}</p>
          </div>
        ) : (
          desktops.map((desktop) => <DesktopCard key={desktop.id} desktop={desktop} />)
        )}
      </div>
    </>
  )
}
