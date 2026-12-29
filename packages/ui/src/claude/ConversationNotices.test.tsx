import { afterEach, describe, expect, it, vi } from 'vitest'
import { createConversation, type ClaudeConversation } from '@shared/claude/conversation'
import { click, unmountAll } from '../test/dom'
import { mountWithHosts } from '../test/hosts'
import { ConversationBanner, LoadingNote, type BannerActions } from './ConversationNotices'

const actions = (): BannerActions => ({
  login: vi.fn(),
  newConversation: vi.fn(),
  retry: vi.fn(),
  retryWake: vi.fn(),
  startFresh: vi.fn()
})

const conversation = (extra: Partial<ClaudeConversation> = {}): ClaudeConversation => ({
  ...createConversation({ id: 'c1', messages: [], favorite: false }, { permissionMode: 'default', model: 'm' }),
  ready: true,
  mcpReady: true,
  status: 'idle',
  ...extra
})

const button = (name: string): HTMLElement => {
  const found = [...document.querySelectorAll('button')].find((b) => b.textContent === name)
  if (!found) throw new Error(`no button ${name}`)
  return found
}

afterEach(unmountAll)

describe('ConversationBanner', () => {
  it('shows nothing for a healthy conversation', () => {
    const host = mountWithHosts(<ConversationBanner conversation={conversation()} actions={actions()} />)
    expect(host.querySelector('.claude-banner')).toBeNull()
  })

  it('offers the sign-in of the terminal on an authentication error', () => {
    const a = actions()
    mountWithHosts(
      <ConversationBanner conversation={conversation({ error: { code: 'auth', message: 'x' } })} actions={a} />
    )
    expect(document.body.textContent).toContain('claude auth login')
    click(button('Entrar com o Claude Code'))
    click(button('Nova conversa'))
    expect(a.login).toHaveBeenCalledTimes(1)
    expect(a.newConversation).toHaveBeenCalledTimes(1)
  })

  it('does not send a remote device to a terminal', () => {
    mountWithHosts(
      <ConversationBanner
        conversation={conversation({ error: { code: 'auth', message: 'x' } })}
        actions={{ ...actions(), remote: true }}
      />
    )
    expect(document.body.textContent).not.toContain('claude auth login')
    expect(document.body.textContent).toContain('Entre para continuar')
  })

  it('shows the error of a failed turn with "Try again", but not while Claude works', () => {
    const a = actions()
    const failed = conversation({ error: { code: 'process', message: 'The CLI crashed' } })
    mountWithHosts(<ConversationBanner conversation={failed} actions={a} />)
    expect(document.body.textContent).toContain('The CLI crashed')
    click(button('Tentar de novo'))
    expect(a.retry).toHaveBeenCalledTimes(1)
    unmountAll()
    const host = mountWithHosts(<ConversationBanner conversation={{ ...failed, status: 'working' }} actions={a} />)
    expect(host.querySelector('.claude-banner')).toBeNull()
  })

  it('shows an executable error without actions', () => {
    mountWithHosts(
      <ConversationBanner
        conversation={conversation({ error: { code: 'executable', message: 'No binary' } })}
        actions={actions()}
      />
    )
    expect(document.body.textContent).toContain('No binary')
    expect(document.querySelectorAll('button')).toHaveLength(0)
  })

  it('tells that the conversation ended and offers another', () => {
    const a = actions()
    mountWithHosts(<ConversationBanner conversation={conversation({ status: 'closed' })} actions={a} />)
    expect(document.body.textContent).toContain('A conversa foi encerrada.')
    click(button('Nova conversa'))
    expect(a.newConversation).toHaveBeenCalledTimes(1)
  })

  it('offers to wake a restored tab that failed to', () => {
    const a = actions()
    mountWithHosts(
      <ConversationBanner conversation={conversation({ dormant: true, wakeState: 'failed' })} actions={a} />
    )
    click(button('Tentar de novo'))
    click(button('Nova conversa'))
    expect(a.retryWake).toHaveBeenCalledTimes(1)
    expect(a.startFresh).toHaveBeenCalledTimes(1)
  })
})

describe('LoadingNote', () => {
  it('names the step while the session starts and disappears when it is ready', () => {
    mountWithHosts(<LoadingNote conversation={conversation({ ready: false })} />)
    expect(document.querySelector('[data-testid="claude-loading"]')).not.toBeNull()
    unmountAll()
    mountWithHosts(<LoadingNote conversation={conversation()} />)
    expect(document.querySelector('[data-testid="claude-loading"]')).toBeNull()
  })
})
