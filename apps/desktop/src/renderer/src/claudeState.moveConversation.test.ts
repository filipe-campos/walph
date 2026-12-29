import { beforeEach, describe, expect, it } from 'vitest'
import { installFakeApi } from './test/fakeApi'

installFakeApi()

const { useStore } = await import('./store')
const { moveConversation } = await import('./claudeState')
const { createConversation } = await import('@shared/claude/conversation')

const conv = (id: string) => createConversation({ id, messages: [] } as never, { permissionMode: 'plan', model: 'm' })
const order = (): string[] => useStore.getState().claude.conversations.map((c) => c.id)

beforeEach(() => {
  useStore.setState((s) => ({ claude: { ...s.claude, activeId: 'b', conversations: ['a', 'b', 'c'].map(conv) } }))
})

describe('moveConversation', () => {
  it('moves a tab forward and backward', () => {
    moveConversation('a', 2)
    expect(order()).toEqual(['b', 'c', 'a'])
    moveConversation('a', 0)
    expect(order()).toEqual(['a', 'b', 'c'])
  })

  it('keeps the active conversation and the other fields', () => {
    moveConversation('b', 0)
    expect(useStore.getState().claude.activeId).toBe('b')
  })

  it('ignores unknown ids and no-op moves without touching the state', () => {
    const before = useStore.getState().claude
    moveConversation('zzz', 1)
    moveConversation('a', 0)
    expect(useStore.getState().claude).toBe(before)
  })
})
