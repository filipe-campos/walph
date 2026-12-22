import { describe, expect, it } from 'vitest'
import { layoutGraph, type GraphRow } from './gitGraph'

const c = (hash: string, ...parents: string[]): { hash: string; parents: string[] } => ({ hash, parents })

const cols = (rows: GraphRow[]): number[] => rows.map((r) => r.column)

describe('layoutGraph', () => {
  it('keeps a linear history in column 0 with one color', () => {
    const { rows } = layoutGraph([c('c', 'b'), c('b', 'a'), c('a')])
    expect(cols(rows)).toEqual([0, 0, 0])
    expect(new Set(rows.map((r) => r.color)).size).toBe(1)
    expect(rows[0]?.top).toEqual([])
    expect(rows[0]?.bottom).toEqual([{ from: 0, to: 0, color: 0 }])
    expect(rows[1]?.top).toEqual([{ from: 0, to: 0, color: 0 }])
    expect(rows[2]?.bottom).toEqual([])
  })

  it('opens a lane for the second parent of a merge and closes it at the fork point', () => {
    // m merges b (first parent) and f (feature); both come from a
    const { rows } = layoutGraph([c('m', 'b', 'f'), c('f', 'a'), c('b', 'a'), c('a')])
    const [m, f, b, a] = rows
    expect(cols(rows)).toEqual([0, 1, 0, 1])
    expect(m?.bottom).toEqual([
      { from: 0, to: 0, color: 0 },
      { from: 0, to: 1, color: 1 }
    ])
    expect(f?.top).toEqual([
      { from: 0, to: 0, color: 0 },
      { from: 1, to: 1, color: 1 }
    ])
    expect(f?.bottom).toEqual([
      { from: 0, to: 0, color: 0 },
      { from: 1, to: 1, color: 1 }
    ])
    // `b` points at `a`, which `f` already waits for in column 1: its line converges there
    expect(b?.bottom).toEqual([
      { from: 1, to: 1, color: 1 },
      { from: 0, to: 1, color: 0 }
    ])
    expect(a?.top).toEqual([{ from: 1, to: 1, color: 1 }])
    expect(a?.bottom).toEqual([])
  })

  it('merges a first parent that already has a lane into that lane', () => {
    // two tips x and y share the parent p
    const { rows } = layoutGraph([c('x', 'p'), c('y', 'p'), c('p')])
    expect(cols(rows)).toEqual([0, 1, 0])
    expect(rows[1]?.bottom).toEqual([
      { from: 0, to: 0, color: 0 },
      { from: 1, to: 0, color: 1 }
    ])
    expect(rows[1]?.top).toEqual([{ from: 0, to: 0, color: 0 }])
  })

  it('gives parallel branches different columns and colors', () => {
    const { rows } = layoutGraph([c('a2', 'a1'), c('b2', 'b1'), c('a1', 'r'), c('b1', 'r'), c('r')])
    expect(cols(rows)).toEqual([0, 1, 0, 1, 0])
    expect(rows[0]?.color).not.toBe(rows[1]?.color)
  })

  it('reuses a freed column for the next branch tip', () => {
    const { rows } = layoutGraph([c('x', 'r'), c('y', 'r'), c('r'), c('z', 'q'), c('q')])
    expect(rows[1]?.column).toBe(1)
    expect(rows[3]?.column).toBe(0)
  })

  it('lays out an octopus merge with one lane per extra parent', () => {
    const { rows } = layoutGraph([c('o', 'p1', 'p2', 'p3'), c('p3'), c('p2'), c('p1')])
    const [o] = rows
    expect(o?.bottom.map((s) => s.to)).toEqual([0, 1, 2])
    expect(new Set(o?.bottom.map((s) => s.color)).size).toBe(3)
    expect(o?.columns).toBe(3)
    expect(cols(rows)).toEqual([0, 2, 1, 0])
  })

  it('keeps a lane open for a parent that is not loaded yet', () => {
    const { rows, state } = layoutGraph([c('m', 'b', 'f')])
    expect(rows[0]?.bottom).toHaveLength(2)
    expect(state.lanes.map((l) => l?.hash)).toEqual(['b', 'f'])
  })

  it('continues across pages as if laid out in one go', () => {
    const history = [c('m', 'b', 'f'), c('f', 'a'), c('b', 'a'), c('a', 'z'), c('z')]
    const whole = layoutGraph(history)
    const first = layoutGraph(history.slice(0, 2))
    const second = layoutGraph(history.slice(2), first.state)
    expect([...first.rows, ...second.rows]).toEqual(whole.rows)
    expect(second.state).toEqual(whole.state)
  })

  it('does not mutate the previous state', () => {
    const first = layoutGraph([c('m', 'b', 'f')])
    const snapshot = JSON.stringify(first.state)
    layoutGraph([c('b', 'a')], first.state)
    expect(JSON.stringify(first.state)).toBe(snapshot)
  })

  it('starts a new lane for a commit nobody points at', () => {
    const { rows } = layoutGraph([c('a', 'p'), c('orphanTip', 'p'), c('p')])
    expect(rows[1]?.top).toEqual([{ from: 0, to: 0, color: 0 }])
    expect(rows[1]?.column).toBe(1)
  })

  it('handles an empty list', () => {
    const { rows, state } = layoutGraph([])
    expect(rows).toEqual([])
    expect(state.lanes).toEqual([])
  })
})
