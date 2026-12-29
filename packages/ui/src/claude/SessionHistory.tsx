import { useMemo, useState } from 'react'
import type { ClaudeSessionSummary } from '@shared/types'
import { Icon } from '../components/Icon'
import { IconButton } from '../components/IconButton'
import { useAsync } from '../components/useAsync'
import { useT } from '../host'
import { relativeTime } from '../lib/relativeTime'
import { favoritesFirst } from './lib/claudeSessions'

/**
 * Previous conversations of the folder (the CLI ones too), with search by title; choosing one resumes it. `load` must
 * keep its identity: it is what the list is keyed by.
 */
export function SessionHistory({
  load,
  onResume,
  onClose
}: {
  load: () => Promise<ClaudeSessionSummary[]>
  onResume: (sessionId: string) => void
  onClose: () => void
}) {
  const t = useT()
  const m = t.claude.history
  const sessions = useAsync(load, [load]).value ?? null
  const [query, setQuery] = useState('')

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    // Favorites first (recency order applies within each group); `title` already comes resolved from the desktop.
    return favoritesFirst((sessions ?? []).filter((s) => !q || s.title.toLowerCase().includes(q)))
  }, [sessions, query])

  return (
    <div className="claude-history" role="dialog" aria-label={m.title}>
      <div className="claude-history-head">
        <input
          autoFocus
          value={query}
          placeholder={m.searchPlaceholder}
          aria-label={m.search}
          data-testid="history-search"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              onClose()
            }
          }}
        />
        <IconButton icon="codicon-close" label={m.close} onClick={onClose} />
      </div>
      <div className="claude-history-list">
        {sessions === null ? (
          <div className="empty-line muted">{t.common.loading}</div>
        ) : shown.length === 0 ? (
          <div className="empty-line muted">{sessions.length === 0 ? m.empty : m.noMatch}</div>
        ) : (
          shown.map((s) => (
            <button
              key={s.sessionId}
              className="claude-history-item"
              data-favorite={s.favorite}
              data-session-id={s.sessionId}
              onClick={() => {
                onClose()
                onResume(s.sessionId)
              }}
            >
              <span className="claude-history-title ellipsis">
                {s.favorite && <Icon name="star" className="claude-history-star" role="img" aria-label={m.favorite} />}
                {s.title || m.untitled}
              </span>
              <span className="claude-history-meta muted">
                {relativeTime(s.lastModified)}
                {s.gitBranch ? ` · ${s.gitBranch}` : ''}
              </span>
            </button>
          ))
        )}
      </div>
    </div>
  )
}
