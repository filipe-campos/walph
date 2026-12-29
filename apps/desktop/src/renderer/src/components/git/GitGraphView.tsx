import { useCallback, useEffect, useMemo, useState, type KeyboardEvent } from 'react'
import { useStore } from '../../store'
import { graphRowId } from '../../lib/gitGraph'
import { loadGitGraph, selectGraphCommit, showGraphMenu } from '../../gitGraphActions'
import { useT } from '../../i18n'
import { Button } from '@ui/components/Button'
import { useRequest } from '../common/useRequest'
import { useVirtualRows } from '../common/useVirtualRows'
import { GitGraphDetails } from './GitGraphDetails'
import { GRAPH_LANE_WIDTH, GRAPH_ROW_HEIGHT } from './GitGraphLanes'
import { GitGraphRow } from './GitGraphRow'

const MAX_LANE_COLUMNS = 12
const LOAD_AHEAD_ROWS = 40

/** The "Git Graph" tab: every branch as lanes, with a details panel for the selected commit. */
export function GitGraphView() {
  const t = useT()
  const root = useStore((s) => s.root)
  const graph = useStore((s) => s.gitGraph)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const count = graph?.commits.length ?? 0
  const { ref, onScroll, start, end, scrollToRow } = useVirtualRows(count, count > 0, GRAPH_ROW_HEIGHT)

  const columns = useMemo(
    () =>
      Math.min(
        MAX_LANE_COLUMNS,
        (graph?.rows ?? []).reduce((max, r) => Math.max(max, r.columns), 1)
      ),
    [graph?.rows]
  )
  const commits = graph?.commits
  const selected = graph?.selected
  const selectedIndex = useMemo(
    () => (selected ? (commits?.findIndex((c) => c.hash === selected) ?? -1) : -1),
    [commits, selected]
  )
  const selectedCommit = selectedIndex >= 0 ? commits?.[selectedIndex] : undefined

  useEffect(() => {
    if (!graph) void loadGitGraph()
  }, [graph])

  const hasMore = !!graph?.hasMore
  const loading = !!graph?.loading
  const failed = !!graph?.failed
  useEffect(() => {
    if (hasMore && !loading && !failed && count > 0 && end >= count - LOAD_AHEAD_ROWS) void loadGitGraph(true)
  }, [hasMore, loading, failed, count, end])

  const openDetails = useCallback(() => setDetailsOpen(true), [])

  useRequest(
    'graphReveal',
    ({ hash }) => {
      const index = graph?.commits.findIndex((c) => c.hash === hash) ?? -1
      if (index < 0) return
      setDetailsOpen(true)
      scrollToRow(index)
    },
    ({ hash }) => !!graph?.commits.some((c) => c.hash === hash)
  )

  const select = (index: number): void => {
    const commit = graph?.commits[Math.max(0, Math.min(count - 1, index))]
    if (!commit) return
    selectGraphCommit(commit.hash)
    scrollToRow(Math.max(0, Math.min(count - 1, index)))
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    const page = Math.max(1, Math.floor((ref.current?.clientHeight ?? 400) / GRAPH_ROW_HEIGHT) - 1)
    const handled = (): void => e.preventDefault()
    switch (e.key) {
      case 'ArrowDown':
        handled()
        return select(selectedIndex + 1)
      case 'ArrowUp':
        handled()
        return select(selectedIndex < 0 ? 0 : selectedIndex - 1)
      case 'PageDown':
        handled()
        return select(selectedIndex + page)
      case 'PageUp':
        handled()
        return select(selectedIndex - page)
      case 'Home':
        handled()
        return select(0)
      case 'End':
        handled()
        return select(count - 1)
      case 'ContextMenu':
        if (!selectedCommit) return
        handled()
        return void showGraphMenu(selectedCommit)
      case 'F10':
        if (!e.shiftKey || !selectedCommit) return
        handled()
        return void showGraphMenu(selectedCommit)
      case 'Enter':
        if (!selectedCommit) return
        handled()
        return setDetailsOpen(true)
      case 'Escape':
        if (!detailsOpen) return
        handled()
        return setDetailsOpen(false)
    }
  }

  if (!root) return null

  return (
    <div
      className="git-graph"
      style={
        {
          '--graph-width': `${columns * GRAPH_LANE_WIDTH}px`,
          '--graph-row-height': `${GRAPH_ROW_HEIGHT}px`
        } as React.CSSProperties
      }
    >
      <div className="graph-header" aria-hidden="true">
        <span className="graph-cell-lanes" />
        <span className="graph-cell-message">{t.git.graph.headers.message}</span>
        <span className="graph-cell-author">{t.git.graph.headers.author}</span>
        <span className="graph-cell-date">{t.git.graph.headers.date}</span>
        <span className="graph-cell-hash">{t.git.graph.headers.hash}</span>
      </div>
      {graph && count > 0 && (
        <div
          ref={ref}
          className="graph-list"
          role="listbox"
          tabIndex={0}
          aria-label={t.git.graph.listLabel}
          aria-activedescendant={selectedCommit ? graphRowId(selectedCommit.hash) : undefined}
          onScroll={onScroll}
          onKeyDown={onKeyDown}
        >
          <div style={{ height: start * GRAPH_ROW_HEIGHT }} />
          {graph.commits.slice(start, end).map((commit, i) => {
            const row = graph.rows[start + i]
            return (
              row && (
                <GitGraphRow
                  key={commit.hash}
                  commit={commit}
                  row={row}
                  columns={columns}
                  selected={commit.hash === graph.selected}
                  onOpen={openDetails}
                />
              )
            )
          })}
          <div style={{ height: (count - end) * GRAPH_ROW_HEIGHT }} />
        </div>
      )}
      {(!graph || loading) && (
        <div className="graph-status empty-line" role="status">
          {t.common.loading}
        </div>
      )}
      {graph && !loading && failed && (
        <div className="graph-status" role="status">
          <span className="muted">{t.git.graph.loadFailed}</span>
          <Button size="sm" onClick={() => void loadGitGraph(count > 0)}>
            {t.common.retry}
          </Button>
        </div>
      )}
      {graph && !loading && !failed && count === 0 && (
        <div className="graph-status empty-line" role="status">
          {t.git.graph.empty}
        </div>
      )}
      {detailsOpen && selectedCommit && (
        <GitGraphDetails
          key={selectedCommit.hash}
          commit={selectedCommit}
          root={root}
          onClose={() => setDetailsOpen(false)}
        />
      )}
    </div>
  )
}
