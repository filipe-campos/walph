// 8px dot with the Claude Code status (design system): breathes while running and pings on entering done,
// attention or error, CSS only: the animation starts when the class changes. Never color only: `aria-label` says the
// state.
import type { ClaudeAgentStatus } from '@shared/types'
import { useT } from '../host'

export function StatusDot({ status }: { status: ClaudeAgentStatus }) {
  const t = useT()
  // Idle is not announced: the dot enters the accessible name of whatever contains it (e.g. the tab).
  return status === 'idle' ? (
    <span className="status-dot idle" aria-hidden />
  ) : (
    <span className={`status-dot ${status}`} role="img" aria-label={t.claude.agentStatus[status]} />
  )
}
