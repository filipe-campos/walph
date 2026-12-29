import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { click, mount, settle, typeInto, unmountAll } from '@ui/test/dom'
import { formatDate } from '@ui/lib/relativeTime'
import { UiHostProvider } from './UiHostProvider'
import { HomePage } from './HomePage'
import { PairPage } from './PairPage'
import { WorkspacePage } from './WorkspacePage'
import * as auth from '../authActions'
import { get, set } from '../store'
import { desktop, installFakeLink, resetStore, workspace } from '../test/helpers'

const render = (node: React.ReactElement): HTMLElement => mount(<UiHostProvider>{node}</UiHostProvider>)

beforeEach(() => {
  resetStore()
  set({ boot: 'ready', link: 'open' })
})
afterEach(() => {
  unmountAll()
  vi.restoreAllMocks()
  resetStore()
})

describe('PairPage', () => {
  it('prefills the code of the QR link and the device name, and shows the failure', async () => {
    set({ boot: 'unpaired', route: { name: 'pair', code: 'ABCD1234' } })
    const pair = vi.spyOn(auth, 'pairBrowser').mockResolvedValue('Código inválido')
    const host = render(<PairPage />)
    const code = host.querySelector<HTMLInputElement>('[data-testid="pair-code"]')!
    const device = host.querySelector<HTMLInputElement>('[data-testid="pair-device"]')!
    expect(code.value).toBe('ABCD1234')
    expect(device.value).not.toBe('')
    typeInto(device, 'My phone')
    click(host.querySelector('[data-testid="pair-submit"]')!)
    await settle()
    expect(pair).toHaveBeenCalledWith('ABCD1234', 'My phone')
    expect(host.querySelector('[data-testid="pair-error"]')?.textContent).toBe('Código inválido')
  })

  it('upper-cases what is typed', () => {
    set({ boot: 'unpaired' })
    const host = render(<PairPage />)
    const code = host.querySelector<HTMLInputElement>('[data-testid="pair-code"]')!
    typeInto(code, 'abcd-efgh')
    expect(code.value).toBe('ABCD-EFGH')
  })
})

describe('HomePage', () => {
  it('lists each desktop with its state and the workspaces with their status, branch and badges', () => {
    set({
      desktops: [desktop('d1'), desktop('d2', false)],
      workspaces: {
        d1: {
          status: 'ready',
          list: [
            workspace('w1', {
              name: 'api',
              branch: 'feat/x',
              status: 'attention',
              unread: 2,
              conversations: [
                {
                  id: 'c1',
                  sessionId: 's1',
                  title: 'T',
                  status: 'idle',
                  agentStatus: 'attention',
                  unread: 1,
                  pending: 3,
                  favorite: false
                }
              ]
            }),
            workspace('w2', { name: 'web', live: false })
          ]
        }
      }
    })
    const host = render(<HomePage />)
    const cards = host.querySelectorAll('[data-testid="desktop"]')
    expect(cards).toHaveLength(2)
    expect(cards[0]?.querySelector('[data-testid="desktop-status"]')?.getAttribute('data-online')).toBe('true')
    expect(cards[1]?.querySelector('[data-testid="desktop-status"]')?.getAttribute('data-online')).toBe('false')
    const rows = host.querySelectorAll<HTMLAnchorElement>('[data-testid="workspace-link"]')
    expect(rows).toHaveLength(2)
    expect(rows[0]?.getAttribute('href')).toBe('/d/d1/w/w1')
    expect(rows[0]?.textContent).toContain('feat/x')
    expect(rows[0]?.querySelector('.badge-attention')?.textContent).toBe('3')
    expect(rows[0]?.querySelector('.badge-unread')?.textContent).toBe('2')
    expect(rows[0]?.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe('Claude Code aguardando você')
    expect(rows[1]?.textContent).toContain('Em repouso')
    expect(cards[1]?.textContent).toContain('O computador está offline')
  })

  it('words when an offline desktop was last seen: "há 5 min" when recent, "em <date>" when old', () => {
    const away = (lastSeenAt: number | null) => ({ ...desktop('d1', false), lastSeenAt })
    set({ desktops: [away(Date.now() - 5 * 60_000)] })
    const recent = render(<HomePage />)
    expect(recent.querySelector('.card-meta')?.textContent).toBe('Visto há 5 min')
    unmountAll()
    const old = Date.now() - 90 * 24 * 60 * 60_000
    set({ desktops: [away(old)] })
    const host = render(<HomePage />)
    expect(host.querySelector('.card-meta')?.textContent).toBe(`Visto em ${formatDate(old)}`)
    unmountAll()
    set({ desktops: [away(null)] })
    expect(render(<HomePage />).querySelector('.card-meta')?.textContent).toBe('Nunca conectado')
  })

  it('explains an empty account', () => {
    const host = render(<HomePage />)
    expect(host.textContent).toContain('Nenhum computador registrado')
  })

  it('moves inside the app on a plain click on a workspace', () => {
    set({ desktops: [desktop('d1')], workspaces: { d1: { status: 'ready', list: [workspace('w1')] } } })
    const host = render(<HomePage />)
    act(() => host.querySelector<HTMLElement>('[data-testid="workspace-link"]')!.click())
    expect(get().route).toEqual({ name: 'workspace', desktopId: 'd1', workspaceId: 'w1' })
  })
})

describe('WorkspacePage', () => {
  const live = {
    id: 'c1',
    sessionId: 's1',
    title: 'Live one',
    status: 'idle' as const,
    agentStatus: 'idle' as const,
    unread: 0,
    pending: 0,
    favorite: true
  }

  it('lists the live sessions and the previous ones (favorites first, without the live ones) and resumes', async () => {
    const link = installFakeLink({
      sessions: () => [
        { sessionId: 's1', title: 'Live one', lastModified: Date.now(), favorite: true },
        { sessionId: 's2', title: 'Older', lastModified: Date.now() - 3_600_000, favorite: false },
        { sessionId: 's3', title: 'Starred', lastModified: Date.now() - 86_400_000, favorite: true }
      ],
      open: () => ({ conversationId: 'c7', sessionId: 's2' })
    })
    set({
      desktops: [desktop('d1')],
      workspaces: { d1: { status: 'ready', list: [workspace('w1', { conversations: [live] })] } }
    })
    const host = render(<WorkspacePage desktopId="d1" workspaceId="w1" />)
    await settle()
    expect(host.querySelectorAll('[data-testid="live-session"]')).toHaveLength(1)
    const previous = [...host.querySelectorAll('[data-testid="previous-session"]')]
    expect(previous.map((row) => row.getAttribute('data-session-id'))).toEqual(['s3', 's2'])
    click(previous[1].querySelector('button')!)
    await settle()
    expect(link.argsOf('open')).toEqual([['w1', { resume: 's2' }]])
    expect(get().route).toMatchObject({ name: 'conversation', conversationId: 'c7' })
  })

  it('opens a new session', async () => {
    const link = installFakeLink({ sessions: () => [], open: () => ({ conversationId: 'c8', sessionId: null }) })
    set({ desktops: [desktop('d1')], workspaces: { d1: { status: 'ready', list: [workspace('w1')] } } })
    const host = render(<WorkspacePage desktopId="d1" workspaceId="w1" />)
    await settle()
    click(host.querySelector('[data-testid="new-session"]')!)
    await settle()
    expect(link.argsOf('open')).toEqual([['w1', {}]])
  })

  it('says when the workspace is gone', () => {
    set({ desktops: [desktop('d1')], workspaces: { d1: { status: 'ready', list: [] } } })
    const host = render(<WorkspacePage desktopId="d1" workspaceId="nope" />)
    expect(host.querySelector('[data-testid="workspace-gone"]')?.textContent).toContain('não está mais aberto')
  })
})
