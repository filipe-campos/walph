import { describe, expect, it } from 'vitest'
import { createConversation, type ClaudeConversation } from '@shared/claude/conversation'
import type { ClaudeMessage } from '@shared/types'
import { prependHistory } from './history'

const message = (uuid: string): ClaudeMessage => ({
  uuid,
  role: 'assistant',
  blocks: [{ type: 'text', text: uuid }],
  parentToolUseId: null
})

function conversation(uuids: string[]): ClaudeConversation {
  const conv = createConversation(
    { id: 'c1', messages: uuids.map(message), favorite: false },
    { permissionMode: 'default', model: 'opus' }
  )
  return { ...conv, notes: [{ key: 'n', at: 1, kind: 'commandOutput', text: 'out', timestamp: 1 }] }
}

describe('prependHistory', () => {
  it('puts the older page first and shifts the notes by what it added', () => {
    const next = prependHistory(conversation(['c', 'd']), 'c', {
      messages: [message('a'), message('b')],
      hasMore: true
    })
    expect(next?.messages.map((m) => m.uuid)).toEqual(['a', 'b', 'c', 'd'])
    expect(next?.notes[0]?.at).toBe(3)
  })

  it('skips the messages it already holds', () => {
    const next = prependHistory(conversation(['b', 'c']), 'b', {
      messages: [message('a'), message('b')],
      hasMore: false
    })
    expect(next?.messages.map((m) => m.uuid)).toEqual(['a', 'b', 'c'])
    expect(next?.notes[0]?.at).toBe(2)
  })

  it('keeps the same conversation when the page adds nothing', () => {
    const conv = conversation(['b'])
    expect(prependHistory(conv, 'b', { messages: [], hasMore: false })).toBe(conv)
  })

  it('refuses a page for a conversation that no longer starts at that message', () => {
    expect(prependHistory(conversation(['x', 'c']), 'c', { messages: [message('a')], hasMore: false })).toBeNull()
  })
})
