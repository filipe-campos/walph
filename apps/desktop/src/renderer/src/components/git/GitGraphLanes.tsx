import { memo } from 'react'
import type { GraphRow, GraphSegment } from '../../lib/gitGraph'

export const GRAPH_ROW_HEIGHT = 26
export const GRAPH_LANE_WIDTH = 14
const GRAPH_LANE_COLORS = 8
const MID = GRAPH_ROW_HEIGHT / 2

const laneX = (column: number): number => column * GRAPH_LANE_WIDTH + GRAPH_LANE_WIDTH / 2

function segmentPath(segment: GraphSegment, half: 'top' | 'bottom'): string {
  const from = laneX(segment.from)
  const to = laneX(segment.to)
  if (half === 'top') {
    return from === to ? `M${from} 0V${MID}` : `M${from} 0C${from} ${MID} ${to} 0 ${to} ${MID}`
  }
  return from === to
    ? `M${from} ${MID}V${GRAPH_ROW_HEIGHT}`
    : `M${from} ${MID}C${from} ${GRAPH_ROW_HEIGHT} ${to} ${MID} ${to} ${GRAPH_ROW_HEIGHT}`
}

const laneClass = (color: number): string => `graph-lane graph-lane-${color % GRAPH_LANE_COLORS}`

/** The lanes of one row: the lines of its two halves and the commit dot. */
export const GitGraphLanes = memo(function GitGraphLanes({ row, columns }: { row: GraphRow; columns: number }) {
  const width = columns * GRAPH_LANE_WIDTH
  return (
    <svg className="graph-svg" width={width} height={GRAPH_ROW_HEIGHT} aria-hidden="true">
      {row.top.map((segment, i) => (
        <path key={`t${i}`} className={laneClass(segment.color)} d={segmentPath(segment, 'top')} />
      ))}
      {row.bottom.map((segment, i) => (
        <path key={`b${i}`} className={laneClass(segment.color)} d={segmentPath(segment, 'bottom')} />
      ))}
      <circle
        className={`graph-node graph-lane-${row.color % GRAPH_LANE_COLORS}`}
        cx={laneX(row.column)}
        cy={MID}
        r={4}
      />
    </svg>
  )
})
