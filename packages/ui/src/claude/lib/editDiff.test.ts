import { describe, expect, it } from 'vitest'
import { editDiffRows } from './editDiff'

const numbered = (n: number): string => Array.from({ length: n }, (_, i) => `line ${i + 1}`).join('\n')

describe('editDiffRows', () => {
  it('has no rows when nothing changed', () => {
    expect(editDiffRows('a\nb\n', 'a\r\nb')).toEqual([])
  })

  it('shows a new file as additions only', () => {
    expect(editDiffRows('', 'a\nb\n')).toEqual([
      { kind: 'add', text: 'a' },
      { kind: 'add', text: 'b' }
    ])
  })

  it('shows a deleted content as removals only', () => {
    expect(editDiffRows('a\nb', '')).toEqual([
      { kind: 'del', text: 'a' },
      { kind: 'del', text: 'b' }
    ])
  })

  it('keeps three lines of context around a change and folds the rest', () => {
    const rows = editDiffRows(numbered(20), numbered(20).replace('line 10', 'changed'))
    expect(rows).toEqual([
      { kind: 'gap', hidden: 6 },
      { kind: 'ctx', text: 'line 7' },
      { kind: 'ctx', text: 'line 8' },
      { kind: 'ctx', text: 'line 9' },
      { kind: 'del', text: 'line 10' },
      { kind: 'add', text: 'changed' },
      { kind: 'ctx', text: 'line 11' },
      { kind: 'ctx', text: 'line 12' },
      { kind: 'ctx', text: 'line 13' },
      { kind: 'gap', hidden: 7 }
    ])
  })

  it('joins close hunks and folds the lines between distant ones', () => {
    const close = editDiffRows(numbered(11), numbered(11).replace('line 3', 'a').replace('line 8', 'b'))
    expect(close.filter((r) => r.kind === 'gap')).toEqual([])
    const far = editDiffRows(numbered(30), numbered(30).replace('line 3', 'a').replace('line 28', 'b'))
    expect(far.filter((r) => r.kind === 'gap')).toEqual([{ kind: 'gap', hidden: 18 }])
  })
})
