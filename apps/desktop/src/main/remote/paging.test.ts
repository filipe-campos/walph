import { describe, expect, it } from 'vitest'
import { createConversation } from '@shared/claude/conversation'
import type { ClaudeMessage } from '@shared/types'
import { newestPage, pageBefore, pageStart } from './paging'

const prompt = (uuid: string): ClaudeMessage => ({
  uuid,
  role: 'user',
  parentToolUseId: null,
  blocks: [{ type: 'text', text: uuid }]
})
const answer = (uuid: string): ClaudeMessage => ({
  uuid,
  role: 'assistant',
  parentToolUseId: null,
  blocks: [{ type: 'toolUse', toolUseId: `t-${uuid}`, name: 'Bash', input: {} }]
})
const result = (uuid: string): ClaudeMessage => ({
  uuid,
  role: 'user',
  parentToolUseId: null,
  blocks: [{ type: 'toolResult', toolUseId: `t-${uuid}`, content: 'ok', isError: false }]
})

// p0 a0 r0 p1 a1 r1 ... (3 messages per turn)
const turns = (n: number): ClaudeMessage[] =>
  Array.from({ length: n }, (_, i) => [prompt(`p${i}`), answer(`a${i}`), result(`r${i}`)]).flat()

describe('pageStart', () => {
  it('moves back to the prompt that started the turn', () => {
    const messages = turns(4)
    // A page of 4 from the end would start at r2 (index 8): the turn starts at p2 (index 6).
    expect(pageStart(messages, messages.length, 4)).toBe(6)
    expect(pageStart(messages, messages.length, 100)).toBe(0)
  })
})

describe('newestPage', () => {
  it('keeps the whole conversation when it fits and rebases the notes otherwise', () => {
    const conv = createConversation(
      { id: 'c', messages: turns(4), favorite: false },
      { permissionMode: 'default', model: '' }
    )
    expect(newestPage(conv, 100)).toEqual({ conversation: conv, hasMore: false })
    const withNotes = {
      ...conv,
      notes: [
        { key: 'n1', at: 1, kind: 'commandOutput' as const, text: 'old', timestamp: 1 },
        { key: 'n2', at: 10, kind: 'commandOutput' as const, text: 'new', timestamp: 2 }
      ]
    }
    const page = newestPage(withNotes, 4)
    expect(page.hasMore).toBe(true)
    expect(page.conversation.messages.map((m) => m.uuid)).toEqual(['p2', 'a2', 'r2', 'p3', 'a3', 'r3'])
    expect(page.conversation.notes).toEqual([{ key: 'n2', at: 4, kind: 'commandOutput', text: 'new', timestamp: 2 }])
  })
})

describe('pageBefore', () => {
  it('returns the turns before the uuid and whether more remain', () => {
    const messages = turns(4)
    expect(pageBefore(messages, 'p2', 3)).toEqual({ messages: messages.slice(3, 6), hasMore: true })
    expect(pageBefore(messages, 'p1', 3)).toEqual({ messages: messages.slice(0, 3), hasMore: false })
    expect(pageBefore(messages, 'p0', 3)).toEqual({ messages: [], hasMore: false })
    expect(pageBefore(messages, 'nope', 3)).toEqual({ messages: [], hasMore: false })
  })
})

describe('page budget', () => {
  it('stops early when the messages are large, keeping at least one', () => {
    const big = (uuid: string): ClaudeMessage => ({
      ...prompt(uuid),
      blocks: [{ type: 'text', text: 'x'.repeat(100) }]
    })
    const messages = [big('a'), big('b'), big('c')]
    expect(pageStart(messages, 3, 150, 400)).toBe(1)
    expect(pageStart(messages, 3, 150, 10)).toBe(2)
  })
})
