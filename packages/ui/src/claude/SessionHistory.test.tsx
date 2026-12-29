import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ClaudeSessionSummary } from '@shared/types'
import { click, press, settle, typeInto, unmountAll } from '../test/dom'
import { mountWithHosts } from '../test/hosts'
import { SessionHistory } from './SessionHistory'

const sessions: ClaudeSessionSummary[] = [
  {
    sessionId: 's1',
    title: 'Refactor billing',
    lastModified: Date.now() - 3_600_000,
    gitBranch: 'main',
    favorite: false
  },
  { sessionId: 's2', title: 'Add CSV export', lastModified: Date.now() - 86_400_000, favorite: true },
  { sessionId: 's3', title: '', lastModified: Date.now() - 2 * 86_400_000, favorite: false }
]

const titles = (): string[] =>
  [...document.querySelectorAll('.claude-history-item')].map((el) => el.getAttribute('data-session-id') ?? '')

afterEach(unmountAll)

describe('SessionHistory', () => {
  it('lists the sessions with the favorites first', async () => {
    mountWithHosts(<SessionHistory load={() => Promise.resolve(sessions)} onResume={vi.fn()} onClose={vi.fn()} />)
    expect(document.body.textContent).toContain('Carregando')
    await settle()
    expect(titles()).toEqual(['s2', 's1', 's3'])
    expect(document.body.textContent).toContain('Sem título')
    expect(document.body.textContent).toContain('main')
  })

  it('filters by title, and says when nothing matches or there are no sessions', async () => {
    mountWithHosts(<SessionHistory load={() => Promise.resolve(sessions)} onResume={vi.fn()} onClose={vi.fn()} />)
    await settle()
    const search = document.querySelector<HTMLInputElement>('[data-testid="history-search"]')!
    typeInto(search, 'csv')
    expect(titles()).toEqual(['s2'])
    typeInto(search, 'zzz')
    expect(document.body.textContent).toContain('Nada encontrado.')
    unmountAll()
    mountWithHosts(<SessionHistory load={() => Promise.resolve([])} onResume={vi.fn()} onClose={vi.fn()} />)
    await settle()
    expect(document.body.textContent).toContain('Nenhuma conversa anterior.')
  })

  it('resumes the chosen session after closing itself', async () => {
    const calls: string[] = []
    mountWithHosts(
      <SessionHistory
        load={() => Promise.resolve(sessions)}
        onResume={(id) => calls.push(`resume ${id}`)}
        onClose={() => calls.push('close')}
      />
    )
    await settle()
    click(document.querySelector('[data-session-id="s1"]')!)
    expect(calls).toEqual(['close', 'resume s1'])
  })

  it('closes with Escape in the search field and with the button', async () => {
    const onClose = vi.fn()
    mountWithHosts(<SessionHistory load={() => Promise.resolve(sessions)} onResume={vi.fn()} onClose={onClose} />)
    await settle()
    expect(press(document.querySelector('[data-testid="history-search"]')!, 'Escape')).toBe(true)
    click(document.querySelector('button[aria-label="Fechar histórico"]')!)
    expect(onClose).toHaveBeenCalledTimes(2)
  })
})
