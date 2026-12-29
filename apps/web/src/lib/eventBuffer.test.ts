import { describe, expect, it } from 'vitest'
import type { ClaudeEvent } from '@shared/types'
import { holdInOrder } from './eventBuffer'

const delta = (index: number, text: string, kind: 'text' | 'thinking' = 'text'): ClaudeEvent => ({
  type: 'delta',
  id: 'c1',
  index,
  kind,
  text
})
const status: ClaudeEvent = { type: 'status', id: 'c1', status: 'idle' }

function hold(...events: ClaudeEvent[]): ClaudeEvent[] {
  const held: ClaudeEvent[] = []
  for (const event of events) holdInOrder(held, event)
  return held
}

describe('holdInOrder', () => {
  it('keeps the events in the order they came', () => {
    expect(hold(status, delta(0, 'a'))).toEqual([status, delta(0, 'a')])
  })

  it('merges the consecutive deltas of one block into one text', () => {
    expect(hold(delta(0, 'Hel'), delta(0, 'lo'), delta(0, '!'))).toEqual([delta(0, 'Hello!')])
  })

  it('does not merge across another event, another block or another kind', () => {
    expect(hold(delta(0, 'a'), status, delta(0, 'b'))).toHaveLength(3)
    expect(hold(delta(0, 'a'), delta(1, 'b'))).toHaveLength(2)
    expect(hold(delta(0, 'a'), delta(0, 'b', 'thinking'))).toHaveLength(2)
  })
})
