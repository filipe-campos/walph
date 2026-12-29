import { Button } from '@ui/components/Button'
import { Modal } from '@ui/components/Modal'
import { UsageReport } from '@ui/claude/UsageReport'
import { useT } from '@ui/host'
import { closeUsage } from '../conversationCommands'
import { useStore } from '../store'

/** The `/usage` report: plan limits and the cost of the session. */
export function UsageSheet() {
  const t = useT()
  const m = t.claude.usageModal
  const usage = useStore((s) => s.usage)
  if (!usage) return null
  return (
    <Modal
      title={m.title}
      className="usage-modal"
      testId="usage-sheet"
      onClose={closeUsage}
      footer={<Button onClick={closeUsage}>{t.common.close}</Button>}
    >
      <div className="usage-body" tabIndex={-1} data-autofocus="" aria-busy={usage.status === 'loading'}>
        {usage.status === 'loading' && (
          <p className="muted" role="status">
            {m.loading}
          </p>
        )}
        {usage.status === 'error' && (
          <p role="alert" data-testid="usage-error">
            {m.loadFailed}
          </p>
        )}
        {usage.status === 'ready' &&
          (usage.report ? (
            <UsageReport report={usage.report} />
          ) : (
            <div data-testid="usage-unsupported">
              <p>{m.unsupported}</p>
              <p className="muted">{m.unsupportedHint}</p>
            </div>
          ))}
      </div>
    </Modal>
  )
}
