import { diffLines } from '@shared/lineDiff'

export type DiffRow = { kind: 'ctx' | 'add' | 'del'; text: string } | { kind: 'gap'; hidden: number }

const CONTEXT_LINES = 3

function linesOf(text: string): string[] {
  if (text === '') return []
  return text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n')
}

/** Unified diff rows of `original` → `proposed`: changed lines with `CONTEXT_LINES` around them, `gap` for the rest. */
export function editDiffRows(original: string, proposed: string): DiffRow[] {
  const before = linesOf(original)
  const after = linesOf(proposed)
  const rows: DiffRow[] = []
  const context = (from: number, to: number): void => {
    for (let i = from; i < to; i++) rows.push({ kind: 'ctx', text: before[i] ?? '' })
  }
  let pos = 0
  for (const hunk of diffLines(before, after)) {
    const between = hunk.oldStart - pos
    if (pos === 0 && rows.length === 0) {
      const shown = Math.min(between, CONTEXT_LINES)
      if (between > shown) rows.push({ kind: 'gap', hidden: between - shown })
      context(hunk.oldStart - shown, hunk.oldStart)
    } else if (between <= 2 * CONTEXT_LINES) context(pos, hunk.oldStart)
    else {
      context(pos, pos + CONTEXT_LINES)
      rows.push({ kind: 'gap', hidden: between - 2 * CONTEXT_LINES })
      context(hunk.oldStart - CONTEXT_LINES, hunk.oldStart)
    }
    for (let i = 0; i < hunk.oldCount; i++) rows.push({ kind: 'del', text: before[hunk.oldStart + i] ?? '' })
    for (let i = 0; i < hunk.newCount; i++) rows.push({ kind: 'add', text: after[hunk.newStart + i] ?? '' })
    pos = hunk.oldStart + hunk.oldCount
  }
  if (rows.length === 0) return rows
  const tail = before.length - pos
  context(pos, pos + Math.min(tail, CONTEXT_LINES))
  if (tail > CONTEXT_LINES) rows.push({ kind: 'gap', hidden: tail - CONTEXT_LINES })
  return rows
}
