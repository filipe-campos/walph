import { describe, expect, it, vi } from 'vitest'

vi.mock('../log', () => ({ createLog: () => ({ error: vi.fn(), warn: vi.fn() }) }))

const { RemoteFailure, toRemoteError } = await import('./errors')
const { ConversationError } = await import('../claude/conversationError')
const { UserError } = await import('../errors')

describe('toRemoteError', () => {
  it('keeps protocol codes, conversation codes and translated messages', () => {
    expect(toRemoteError('m', new RemoteFailure('workspaceGone', 'gone'))).toEqual({
      code: 'workspaceGone',
      message: 'gone'
    })
    expect(toRemoteError('m', new ConversationError('closed'))).toMatchObject({ code: 'closed' })
    expect(toRemoteError('m', new UserError('Traduzido'))).toEqual({ code: 'user', message: 'Traduzido' })
  })

  it('hides the details of anything unexpected', () => {
    const error = toRemoteError('m', new Error('ENOENT /Users/me/secret'))
    expect(error.code).toBe('unexpected')
    expect(error.message).not.toContain('/Users/me')
  })
})
