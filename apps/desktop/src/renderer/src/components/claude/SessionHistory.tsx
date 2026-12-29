import { SessionHistory as SharedSessionHistory } from '@ui/claude/SessionHistory'
import { resumeSession } from '../../claudeLifecycle'
import { loadSessions } from '../../claudeSessionMeta'

/** Previous conversations of the folder; clicking resumes the conversation. */
export function SessionHistory({ onClose }: { onClose: () => void }) {
  return (
    <SharedSessionHistory
      load={loadSessions}
      onResume={(sessionId) => void resumeSession(sessionId)}
      onClose={onClose}
    />
  )
}
