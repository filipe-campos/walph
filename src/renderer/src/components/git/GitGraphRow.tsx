import { memo } from 'react'
import type { GitGraphCommit, GitRefLabel } from '@shared/types'
import { graphRowId, type GraphRow } from '../../lib/gitGraph'
import { formatDate } from '../../lib/relativeTime'
import { selectGraphCommit, showGraphMenu } from '../../gitGraphActions'
import { useT } from '../../i18n'
import { GitGraphLanes } from './GitGraphLanes'

function RefBadge({ label }: { label: GitRefLabel }) {
  const t = useT()
  return (
    <span className={`graph-ref graph-ref-${label.kind}`} title={t.git.graph.refTitle[label.kind]}>
      {label.name}
    </span>
  )
}

export const GitGraphRow = memo(function GitGraphRow({
  commit,
  row,
  columns,
  selected,
  onOpen
}: {
  commit: GitGraphCommit
  row: GraphRow
  columns: number
  selected: boolean
  onOpen: (hash: string) => void
}) {
  const t = useT()
  return (
    <div
      id={graphRowId(commit.hash)}
      role="option"
      aria-selected={selected}
      aria-label={t.git.graph.rowLabel(commit.subject, commit.author, commit.shortHash)}
      className={`graph-row${selected ? ' selected' : ''}`}
      data-hash={commit.hash}
      onClick={() => {
        selectGraphCommit(commit.hash)
        onOpen(commit.hash)
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        selectGraphCommit(commit.hash)
        void showGraphMenu(commit)
      }}
    >
      <span className="graph-cell-lanes">
        <GitGraphLanes row={row} columns={columns} />
      </span>
      <span className="graph-cell-message">
        {commit.refs.map((label) => (
          <RefBadge key={`${label.kind}:${label.name}`} label={label} />
        ))}
        <span className="ellipsis graph-subject" title={commit.subject}>
          {commit.subject}
        </span>
      </span>
      <span className="ellipsis muted graph-cell-author" title={`${commit.author} <${commit.email}>`}>
        {commit.author}
      </span>
      <span className="ellipsis muted graph-cell-date">{formatDate(commit.date)}</span>
      <span className="muted graph-cell-hash">{commit.shortHash}</span>
    </div>
  )
})
