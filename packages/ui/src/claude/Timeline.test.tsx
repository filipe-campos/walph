import { afterEach, describe, expect, it, vi } from 'vitest'
import { createConversation, type ClaudeConversation } from '@shared/claude/conversation'
import type { ClaudeMessage } from '@shared/types'
import { click, getByRole, queryAllByRole, unmountAll } from '../test/dom'
import { fakeClaudeHost, mountWithHosts } from '../test/hosts'
import type { ClaudeHost } from './claudeHost'
import { Timeline } from './Timeline'

const msg = (m: Partial<ClaudeMessage> & Pick<ClaudeMessage, 'uuid' | 'role' | 'blocks'>): ClaudeMessage => ({
  parentToolUseId: null,
  ...m
})

const conversation: ClaudeConversation = {
  ...createConversation({ id: 'c1', messages: [], favorite: false }, { permissionMode: 'default', model: 'm' }),
  status: 'idle',
  messages: [
    msg({ uuid: 'u1', role: 'user', checkpoint: true, blocks: [{ type: 'text', text: 'fix the bug' }] }),
    msg({
      uuid: 'a1',
      role: 'assistant',
      blocks: [
        {
          type: 'toolUse',
          toolUseId: 't1',
          name: 'Edit',
          input: { file_path: '/work/src/a.ts', old_string: 'x', new_string: 'y' }
        }
      ]
    }),
    msg({ uuid: 'u2', role: 'user', blocks: [{ type: 'toolResult', toolUseId: 't1', content: 'ok', isError: false }] }),
    msg({ uuid: 'a2', role: 'assistant', blocks: [{ type: 'text', text: 'Done.' }] })
  ]
}

afterEach(unmountAll)

function mountTimeline(claude: Partial<ClaudeHost> = {}): ClaudeHost {
  const host = fakeClaudeHost({ root: '/work', ...claude }, [conversation])
  mountWithHosts(<Timeline conversation={conversation} active />, { claude: host })
  return host
}

describe('Timeline', () => {
  it('renders the messages, the tool row and the turn summary', () => {
    mountTimeline()
    const log = getByRole(document.body, 'log', 'Conversa')
    expect(log.textContent).toContain('fix the bug')
    expect(log.textContent).toContain('Done.')
    expect(log.querySelector('[data-tool="Edit"]')).not.toBeNull()
    expect(log.querySelector('[data-turn-summary]')).not.toBeNull()
  })

  it('hides what the host cannot do', () => {
    mountTimeline()
    expect(document.querySelector('.claude-file-link')).toBeNull()
    expect(queryAllByRole(document.body, 'button', 'Revisar src/a.ts')).toHaveLength(0)
    expect(queryAllByRole(document.body, 'button', 'Voltar até antes desta mensagem')).toHaveLength(0)
  })

  it('opens, reviews and rewinds through the host when it can', () => {
    const openPath = vi.fn()
    const reviewChangedFile = vi.fn()
    const rewind = vi.fn()
    const focusPrompt = vi.fn()
    mountTimeline({ openPath, reviewChangedFile, rewind, focusPrompt })
    click(document.querySelector<HTMLElement>('.claude-tool .claude-file-link')!)
    expect(openPath).toHaveBeenCalledWith('/work/src/a.ts')
    click(getByRole(document.body, 'button', 'Revisar src/a.ts'))
    expect(reviewChangedFile).toHaveBeenCalledWith('/work/src/a.ts')
    click(getByRole(document.body, 'button', 'Voltar até antes desta mensagem'))
    click(getByRole(document.body, 'button', 'Só a conversa'))
    expect(rewind).toHaveBeenCalledWith('c1', 'u1', { code: false, conversation: true }, 'fix the bug')
    expect(focusPrompt).toHaveBeenCalled()
  })
})
