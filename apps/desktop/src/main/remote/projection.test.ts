import { describe, expect, it } from 'vitest'
import type { ClaudeMessage } from '@shared/types'
import { clipText, projectEvent, projectRequest } from './projection'

const message = (blocks: ClaudeMessage['blocks']): ClaudeMessage => ({
  uuid: 'm',
  role: 'assistant',
  parentToolUseId: null,
  blocks
})

describe('remote projection', () => {
  it('replaces large images with a note and cuts long texts, keeping small ones as they are', () => {
    const big = 'x'.repeat(600 * 1024)
    const event = projectEvent({
      type: 'message',
      id: 'c',
      message: message([
        { type: 'image', mediaType: 'image/png', data: big },
        { type: 'image', mediaType: 'image/png', data: 'small' },
        { type: 'toolResult', toolUseId: 't', content: big, isError: false },
        { type: 'toolUse', toolUseId: 't', name: 'Write', input: { file_path: '/a', content: big, nested: [big] } },
        { type: 'text', text: 'short' }
      ])
    })
    if (event.type !== 'message') throw new Error('unexpected')
    const [image, small, result, use, text] = event.message.blocks
    expect(image).toEqual({ type: 'text', text: expect.stringContaining('imagem') })
    expect(small).toEqual({ type: 'image', mediaType: 'image/png', data: 'small' })
    expect(result?.type === 'toolResult' && result.content.length).toBeLessThan(big.length)
    expect(JSON.stringify(use).length).toBeLessThan(big.length)
    expect(text).toEqual({ type: 'text', text: 'short' })
  })

  it('bounds both sides of an edit proposal and leaves other events alone', () => {
    const edit = projectRequest({
      kind: 'edit',
      requestId: 'r',
      toolName: 'Edit',
      path: '/a',
      original: 'o'.repeat(2 * 1024 * 1024),
      proposed: 'p',
      isNewFile: false
    })
    expect(edit.kind === 'edit' && edit.original.length).toBeLessThan(1.1 * 1024 * 1024)
    expect(edit.kind === 'edit' && edit.proposed).toBe('p')
    const status = { type: 'status', id: 'c', status: 'idle' } as const
    expect(projectEvent(status)).toBe(status)
    expect(clipText('abc', 2)).toMatch(/^ab…/)
  })
})
