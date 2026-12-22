import { describe, expect, it } from 'vitest'
import { lineToOffset, monotonicAnchors, offsetToLine, type ScrollAnchor } from './scrollSync'

const anchors: ScrollAnchor[] = [
  { line: 1, top: 0 },
  { line: 11, top: 100 },
  { line: 21, top: 400 }
]

describe('scrollSync', () => {
  it('maps anchor lines exactly', () => {
    expect(lineToOffset(anchors, 11)).toBe(100)
    expect(offsetToLine(anchors, 400)).toBe(21)
  })

  it('interpolates between anchors in both directions', () => {
    expect(lineToOffset(anchors, 6)).toBe(50)
    expect(lineToOffset(anchors, 16)).toBe(250)
    expect(offsetToLine(anchors, 250)).toBe(16)
  })

  it('round-trips fractional lines', () => {
    const top = lineToOffset(anchors, 13.4)
    expect(offsetToLine(anchors, top)).toBeCloseTo(13.4)
  })

  it('starts from line 1 at the top when the first block starts later', () => {
    const late = [
      { line: 5, top: 40 },
      { line: 9, top: 80 }
    ]
    expect(lineToOffset(late, 1)).toBe(0)
    expect(lineToOffset(late, 3)).toBe(20)
    expect(offsetToLine(late, 20)).toBe(3)
  })

  it('clamps beyond the last anchor', () => {
    expect(lineToOffset(anchors, 99)).toBe(400)
    expect(offsetToLine(anchors, 9999)).toBe(21)
    expect(lineToOffset(anchors, 0)).toBe(0)
  })

  it('handles empty anchors and zero-height spans', () => {
    expect(lineToOffset([], 5)).toBe(0)
    expect(offsetToLine([], 5)).toBe(1)
    const flat = [
      { line: 1, top: 0 },
      { line: 5, top: 50 },
      { line: 9, top: 50 }
    ]
    expect(offsetToLine(flat, 50)).toBe(9)
  })

  it('drops anchors that break monotonicity', () => {
    expect(
      monotonicAnchors([
        { line: 1, top: 0 },
        { line: 3, top: 90 },
        { line: 5, top: 40 },
        { line: 7, top: 120 }
      ])
    ).toEqual([
      { line: 1, top: 0 },
      { line: 3, top: 90 },
      { line: 7, top: 120 }
    ])
  })
})
