/** A line crossing half a row: `from` is the column at the outer edge, `to` the column at the row's middle. */
export interface GraphSegment {
  from: number
  to: number
  color: number
}

export interface GraphRow {
  hash: string
  column: number
  color: number
  /** Lines of the upper half (top edge → middle), including the ones that end at this commit. */
  top: GraphSegment[]
  /** Lines of the lower half (middle → bottom edge): the ones that continue plus the ones to the parents. */
  bottom: GraphSegment[]
  /** Columns the row touches; the graph width is the maximum over the rows. */
  columns: number
}

interface Lane {
  /** Hash of the commit this lane is waiting for. */
  hash: string
  color: number
}

/** Open lanes after the last laid out row; carrying it over lays out the next page without redoing the previous. */
export interface LaneState {
  lanes: readonly (Lane | null)[]
  nextColor: number
}

export const emptyLaneState = (): LaneState => ({ lanes: [], nextColor: 0 })

interface GraphCommit {
  hash: string
  parents: readonly string[]
}

function trimTrailing(lanes: (Lane | null)[]): (Lane | null)[] {
  let end = lanes.length
  while (end > 0 && lanes[end - 1] === null) end--
  return lanes.slice(0, end)
}

function layoutOne(commit: GraphCommit, state: LaneState): { row: GraphRow; state: LaneState } {
  const before = state.lanes
  let nextColor = state.nextColor
  const waiting: number[] = []
  before.forEach((lane, i) => {
    if (lane?.hash === commit.hash) waiting.push(i)
  })

  const lanes = [...before]
  const firstFree = (): number => {
    const free = lanes.indexOf(null)
    return free === -1 ? lanes.length : free
  }

  let column = waiting[0]
  let color: number
  if (column === undefined) {
    column = firstFree()
    color = nextColor++
  } else {
    color = before[column]?.color ?? 0
  }

  const top: GraphSegment[] = []
  const bottom: GraphSegment[] = []
  before.forEach((lane, i) => {
    if (!lane) return
    const ends = lane.hash === commit.hash
    top.push({ from: i, to: ends ? column : i, color: lane.color })
    if (!ends) bottom.push({ from: i, to: i, color: lane.color })
  })
  for (const i of waiting) lanes[i] = null

  commit.parents.forEach((parent, index) => {
    const existing = lanes.findIndex((lane) => lane?.hash === parent)
    if (existing !== -1) {
      const lane = lanes[existing]
      bottom.push({ from: column, to: existing, color: index === 0 ? color : (lane?.color ?? color) })
      return
    }
    if (index === 0) {
      lanes[column] = { hash: parent, color }
      bottom.push({ from: column, to: column, color })
      return
    }
    const target = firstFree()
    const laneColor = nextColor++
    lanes[target] = { hash: parent, color: laneColor }
    bottom.push({ from: column, to: target, color: laneColor })
  })

  const after = trimTrailing(lanes)
  const columns = Math.max(before.length, after.length, column + 1, ...bottom.map((s) => s.to + 1))
  return { row: { hash: commit.hash, column, color, top, bottom, columns }, state: { lanes: after, nextColor } }
}

/**
 * Lanes of commits in topological order (children before parents). A parent that is not in the list yet keeps its
 * lane open to the bottom edge, and the returned state continues from there with the next page.
 */
export function layoutGraph(
  commits: readonly GraphCommit[],
  from: LaneState = emptyLaneState()
): { rows: GraphRow[]; state: LaneState } {
  const rows: GraphRow[] = []
  let state = from
  for (const commit of commits) {
    const next = layoutOne(commit, state)
    rows.push(next.row)
    state = next.state
  }
  return { rows, state }
}

export const graphRowId = (hash: string): string => `git-graph-row-${hash}`
