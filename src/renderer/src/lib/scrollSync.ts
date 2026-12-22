// Scroll sync between the Markdown source and its preview: both sides are mapped through anchors (source line and
// the pixel offset where that line starts in the preview), interpolating linearly in between.

export interface ScrollAnchor {
  line: number
  top: number
}

const START: ScrollAnchor = { line: 1, top: 0 }

function bracket(
  anchors: readonly ScrollAnchor[],
  key: 'line' | 'top',
  value: number
): [ScrollAnchor, ScrollAnchor] | null {
  const first = anchors[0]
  const last = anchors.at(-1)
  if (!first || !last) return null
  let before = first[key] > START[key] ? START : first
  for (const anchor of anchors) {
    if (anchor[key] > value) return [before, anchor]
    before = anchor
  }
  return [before, before]
}

function interpolate(a: number, b: number, from: number, to: number, value: number): number {
  if (b === a) return from
  const ratio = Math.min(Math.max((value - a) / (b - a), 0), 1)
  return from + (to - from) * ratio
}

/** Preview offset of a (possibly fractional) source line. `anchors` are sorted and include a final end anchor. */
export function lineToOffset(anchors: readonly ScrollAnchor[], line: number): number {
  const pair = bracket(anchors, 'line', line)
  if (!pair) return 0
  const [a, b] = pair
  return interpolate(a.line, b.line, a.top, b.top, line)
}

/** Fractional source line shown at a preview offset. */
export function offsetToLine(anchors: readonly ScrollAnchor[], top: number): number {
  const pair = bracket(anchors, 'top', top)
  if (!pair) return 1
  const [a, b] = pair
  return interpolate(a.top, b.top, a.line, b.line, top)
}

/**
 * Drops anchors that would make the mapping non-monotonic (blocks that moved out of order, hidden ones): the
 * interpolation needs both coordinates to grow.
 */
export function monotonicAnchors(anchors: readonly ScrollAnchor[]): ScrollAnchor[] {
  const result: ScrollAnchor[] = []
  for (const anchor of anchors) {
    const last = result.at(-1)
    if (!last || (anchor.line > last.line && anchor.top >= last.top)) result.push(anchor)
  }
  return result
}
