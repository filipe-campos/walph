import { useT } from '@ui/host'
import { useStore } from '../store'

/** Tells that the relay is out of reach; the app keeps what it already shows and reconnects by itself. */
export function ConnectionPill() {
  const t = useT()
  const link = useStore((s) => s.link)
  if (link === 'open') return null
  return (
    <div className="connection-pill" role="status" data-testid="connection-pill">
      <i className="codicon codicon-loading codicon-modifier-spin" aria-hidden />
      {link === 'connecting' ? t.web.connection.connecting : t.web.connection.offline}
    </div>
  )
}
