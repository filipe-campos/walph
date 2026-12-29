import { useT } from '@ui/host'
import { Button } from '@ui/components/Button'
import { dismissNotifyPrompt, enableNotifications } from '../pushActions'
import { useStore } from '../store'

/** Offered once right after pairing: notifications are what make the phone useful when the app is closed. */
export function NotifyBanner() {
  const t = useT()
  const m = t.web.notifyBanner
  const show = useStore((s) => s.notifyPrompt)
  const busy = useStore((s) => s.notifications.busy)
  if (!show) return null
  return (
    <section className="banner" aria-label={m.title} data-testid="notify-banner">
      <i className="codicon codicon-bell banner-icon" aria-hidden />
      <div className="banner-text">
        <strong>{m.title}</strong>
        <span className="muted">{m.text}</span>
      </div>
      <div className="banner-actions">
        <Button
          variant="primary"
          size="sm"
          busy={busy}
          data-testid="notify-enable"
          onClick={() => {
            dismissNotifyPrompt()
            void enableNotifications()
          }}
        >
          {m.enable}
        </Button>
        <Button size="sm" variant="ghost" onClick={dismissNotifyPrompt}>
          {m.later}
        </Button>
      </div>
    </section>
  )
}
