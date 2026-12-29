import { loadClaudeUsage } from '../../claudeMcpActions'
import { UsageReport } from '@ui/claude/UsageReport'
import { closeUsageModal } from '../../overlayActions'
import { useT } from '../../i18n'
import { useConversationOverlay } from './useConversationOverlay'
import { errorMessage } from '@ui/lib/errors'
import { Modal } from '@ui/components/Modal'
import { useAsync } from '@ui/components/useAsync'
import { Button } from '@ui/components/Button'

/**
 * Plan usage and session cost of the conversation (`/usage`). Mounted in `App`; the id comes from the store
 * (`openUsageModal`).
 */
export function UsageModal() {
  const id = useConversationOverlay('usage', closeUsageModal)
  if (!id) return null
  return <UsageModalContent key={id} conversationId={id} />
}

function UsageModalContent({ conversationId }: { conversationId: string }) {
  const t = useT()
  const m = t.claude.usageModal
  const { status, value: report, error, reload } = useAsync(() => loadClaudeUsage(conversationId), [conversationId])

  const loading = status === 'loading'
  return (
    <Modal
      title={m.title}
      className="usage-modal"
      testId="claude-usage-modal"
      onClose={closeUsageModal}
      footer={
        <Button type="button" data-testid="usage-refresh" busy={loading} onClick={reload}>
          <i className="codicon codicon-refresh" aria-hidden /> {t.common.refresh}
        </Button>
      }
    >
      <div className="usage-body" tabIndex={-1} data-autofocus="" aria-busy={loading}>
        {status === 'loading' && (
          <div className="empty-state" role="status" data-testid="usage-loading">
            {m.loading}
          </div>
        )}
        {status === 'error' && (
          <div className="empty-state" role="alert" data-testid="usage-error">
            <p>{errorMessage(error) || m.loadFailed}</p>
          </div>
        )}
        {status === 'success' &&
          (report ? (
            <UsageReport report={report} />
          ) : (
            <div className="empty-state" data-testid="usage-unsupported">
              <p>{m.unsupported}</p>
              <p className="muted">{m.unsupportedHint}</p>
            </div>
          ))}
      </div>
    </Modal>
  )
}
