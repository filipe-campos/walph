import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { click, mount, press, settle, typeInto, unmountAll } from '@ui/test/dom'
import { ClaudeHostContext } from '@ui/claude/claudeHost'
import { UiHostProvider } from './UiHostProvider'
import { WebPrompt } from './WebPrompt'
import { putEntry } from '../conversationState'
import { flushDrafts, getSentHistory } from '../drafts'
import { webClaudeHost } from '../hosts'
import { focusShownPrompt, setPromptText } from '../promptBridge'
import { RpcError } from '../remote/socket'
import { conversationKey, get, set } from '../store'
import { conversation, desktop, installFakeLink, resetStore, stubMatchMedia } from '../test/helpers'

vi.mock('../lib/image', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  prepareImage: vi.fn()
}))
const { prepareImage } = await import('../lib/image')

const KEY = conversationKey('d1', 'w1', 'c1')
const commands = [
  { name: 'review', description: 'Review the code', argumentHint: '', scope: 'project' as const },
  { name: 'compact', description: 'Compact', argumentHint: '', scope: 'builtin' as const }
]

function render(
  props: { working?: boolean; offline?: boolean; suggestion?: string | null; allowBypass?: boolean } = {}
): HTMLElement {
  putEntry(KEY, {
    status: 'ready',
    conversation: conversation('c1', { commands }),
    hasMore: false,
    loadingMore: false,
    stale: false,
    failure: null
  })
  return mount(
    <UiHostProvider>
      <ClaudeHostContext.Provider
        value={webClaudeHost(
          { desktopId: 'd1', workspaceId: 'w1' },
          { root: null, allowBypassPermissions: props.allowBypass ?? false }
        )}
      >
        <WebPrompt
          desktopId="d1"
          workspaceId="w1"
          conversationId="c1"
          commands={commands}
          suggestion={props.suggestion ?? null}
          working={props.working ?? false}
          loading={false}
          offline={props.offline ?? false}
        />
      </ClaudeHostContext.Provider>
    </UiHostProvider>
  )
}

const input = (host: HTMLElement): HTMLTextAreaElement =>
  host.querySelector<HTMLTextAreaElement>('[data-testid="claude-input"]')!

beforeEach(() => {
  resetStore()
  stubMatchMedia()
  set({
    boot: 'ready',
    link: 'open',
    desktops: [desktop('d1')]
  })
})
afterEach(() => {
  unmountAll()
  resetStore()
})

describe('WebPrompt', () => {
  it('sends the text with Enter and clears the box once it was sent', async () => {
    const link = installFakeLink({ send: () => 'u1', commands: () => commands })
    const host = render()
    const box = input(host)
    typeInto(box, 'fix the bug')
    expect(press(box, 'Enter')).toBe(true)
    await settle()
    expect(link.argsOf('send')).toEqual([['w1', 'c1', { text: 'fix the bug', images: [] }]])
    expect(box.value).toBe('')
  })

  it('breaks the line on Enter with a touch screen and sends with the button', async () => {
    stubMatchMedia({ '(pointer: coarse)': true })
    const link = installFakeLink({ send: () => 'u1', commands: () => commands })
    const host = render()
    const box = input(host)
    typeInto(box, 'one')
    expect(press(box, 'Enter')).toBe(false)
    expect(link.argsOf('send')).toHaveLength(0)
    click(host.querySelector('[data-testid="claude-send"]')!)
    await settle()
    expect(link.argsOf('send')).toHaveLength(1)
  })

  it('shows the commands after a slash, filters them and completes the one marked with Enter', async () => {
    installFakeLink({ commands: () => commands })
    const host = render()
    const box = input(host)
    typeInto(box, '/')
    await settle()
    const menu = host.querySelector('[data-testid="claude-slash-menu"]')
    expect(menu?.querySelectorAll('[role="option"]')).toHaveLength(commands.length + 3)
    typeInto(box, '/rev')
    await settle()
    expect([...host.querySelectorAll('[role="option"]')].map((o) => o.getAttribute('data-command'))).toEqual(['review'])
    expect(press(box, 'Enter')).toBe(true)
    expect(box.value).toBe('/review ')
    expect(host.querySelector('[data-testid="claude-slash-menu"]')).toBeNull()
  })

  it('keeps the commands of the snapshot in the menu when the list cannot be read', async () => {
    installFakeLink({
      commands: () => {
        throw new RpcError({ code: 'timeout', message: '' })
      }
    })
    const host = render()
    typeInto(input(host), '/rev')
    await settle()
    expect([...host.querySelectorAll('[role="option"]')].map((o) => o.getAttribute('data-command'))).toEqual(['review'])
  })

  it('closes the menu with Escape and interrupts a working turn with Escape', async () => {
    const link = installFakeLink({ commands: () => commands, interrupt: () => undefined })
    const host = render({ working: true })
    const box = input(host)
    typeInto(box, '/')
    await settle()
    expect(press(box, 'Escape')).toBe(true)
    expect(host.querySelector('[data-testid="claude-slash-menu"]')).toBeNull()
    expect(link.argsOf('interrupt')).toHaveLength(0)
    typeInto(box, '')
    press(box, 'Escape')
    expect(link.argsOf('interrupt')).toEqual([['w1', 'c1']])
  })

  it('does not send while the computer is offline and keeps the draft', async () => {
    const link = installFakeLink({ send: () => 'u1' })
    const host = render({ offline: true })
    const box = input(host)
    typeInto(box, 'hello')
    press(box, 'Enter')
    await settle()
    expect(link.argsOf('send')).toHaveLength(0)
    expect(box.value).toBe('hello')
    expect(box.placeholder).toBe('O computador está offline')
  })

  it('opens a new session for /clear', async () => {
    const link = installFakeLink({ open: () => ({ conversationId: 'c2', sessionId: null }), commands: () => commands })
    const host = render()
    const box = input(host)
    typeInto(box, '/clear')
    // The menu is open on `/clear`: Enter with the command written in full submits.
    press(box, 'Enter')
    await settle()
    expect(link.argsOf('open')).toEqual([['w1', { model: 'opus', permissionMode: 'default' }]])
    expect(get().route).toMatchObject({ name: 'conversation', conversationId: 'c2' })
  })

  it('offers the next prompt suggestion in an empty box', () => {
    const host = render({ suggestion: 'run the tests' })
    const chip = host.querySelector<HTMLElement>('[data-testid="claude-suggestion"]')!
    expect(chip.getAttribute('aria-label')).toBe('Usar a sugestão: run the tests')
    act(() => chip.click())
    expect(input(host).value).toBe('run the tests')
    expect(host.querySelector('[data-testid="claude-suggestion"]')).toBeNull()
  })

  it('keeps the draft of a conversation when the box is opened again', () => {
    installFakeLink()
    const first = render()
    typeInto(input(first), 'half written')
    unmountAll()
    const second = render()
    expect(input(second).value).toBe('half written')
  })

  describe('workspace files', () => {
    const files = { files: ['README.md', 'src/app.ts', 'src/lib/util.ts'], truncated: false }

    const openMention = async (host: HTMLElement, text = '@src'): Promise<void> => {
      typeInto(input(host), text)
      await settle()
    }

    it('lists the files after an @ and turns the chosen one into a chip instead of text', async () => {
      const link = installFakeLink({ projectFiles: () => files, send: () => 'u1', commands: () => commands })
      const host = render()
      await openMention(host, 'look at @app')
      const menu = host.querySelector('[data-testid="claude-mention-menu"]')
      expect(menu?.textContent).toContain('app.ts')
      expect(press(input(host), 'Enter')).toBe(true)
      expect(input(host).value).toBe('look at ')
      expect(host.querySelector('[data-kind="file"]')?.getAttribute('data-name')).toBe('app.ts')
      typeInto(input(host), 'look at it')
      press(input(host), 'Enter')
      await settle()
      expect(link.argsOf('send')).toEqual([
        ['w1', 'c1', { text: 'look at it', images: [], attachments: [{ path: 'src/app.ts' }] }]
      ])
      expect(host.querySelector('[data-kind="file"]')).toBeNull()
      expect(link.argsOf('projectFiles')).toHaveLength(1)
    })

    it('makes a folder chip and keeps it until it is removed', async () => {
      installFakeLink({ projectFiles: () => files, send: () => 'u1' })
      const host = render()
      await openMention(host, '@lib')
      const options = [...host.querySelectorAll('[role="option"]')]
      const lib = options.find((o) => o.textContent?.startsWith('lib'))!
      act(() => void lib.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })))
      const chip = host.querySelector('[data-kind="file"]')
      expect(chip?.getAttribute('data-name')).toBe('lib/')
      click(chip!.querySelector('button')!)
      expect(host.querySelector('[data-kind="file"]')).toBeNull()
    })

    it('sends a message made only of a file chip', async () => {
      const link = installFakeLink({ projectFiles: () => files, send: () => 'u1' })
      const host = render()
      await openMention(host, '@README')
      press(input(host), 'Enter')
      click(host.querySelector('[data-testid="claude-send"]')!)
      await settle()
      expect(link.argsOf('send')).toEqual([
        ['w1', 'c1', { text: '', images: [], attachments: [{ path: 'README.md' }] }]
      ])
    })

    it('also attaches the mentions typed by hand that exist, with their range, and ignores the ones that do not', async () => {
      const link = installFakeLink({ projectFiles: () => files, send: () => 'u1' })
      const host = render()
      typeInto(input(host), 'check @src/app.ts#L3-9 and @someone')
      press(input(host), 'Escape')
      press(input(host), 'Enter')
      await settle()
      expect(link.argsOf('send')).toEqual([
        [
          'w1',
          'c1',
          {
            text: 'check @src/app.ts#L3-9 and @someone',
            images: [],
            attachments: [{ path: 'src/app.ts', startLine: 3, endLine: 9 }]
          }
        ]
      ])
    })

    it('sends without attachments when the file list cannot be read', async () => {
      const link = installFakeLink({
        projectFiles: () => {
          throw new RpcError({ code: 'timeout', message: '' })
        },
        send: () => 'u1'
      })
      const host = render()
      typeInto(input(host), 'see @src/app.ts')
      press(input(host), 'Escape')
      press(input(host), 'Enter')
      await settle()
      expect(link.argsOf('send')).toEqual([['w1', 'c1', { text: 'see @src/app.ts', images: [] }]])
    })

    it('clears the sent chips and keeps the history even when the person typed on during the send', async () => {
      let release: () => void = () => undefined
      installFakeLink({
        projectFiles: () => files,
        send: () => new Promise<string>((resolve) => (release = () => resolve('u1')))
      })
      const host = render()
      await openMention(host, '@README')
      press(input(host), 'Enter')
      typeInto(input(host), 'explain')
      press(input(host), 'Enter')
      await settle()
      // Typing the next message while the send is in flight.
      typeInto(input(host), 'next one')
      release()
      await settle()
      expect(host.querySelector('[data-kind="file"]')).toBeNull()
      expect(input(host).value).toBe('next one')
      // The box can send again right away (the guard was released).
      press(input(host), 'Enter')
      await settle()
      expect(getSentHistory()).toEqual(['explain'])
    })

    it('does not read the file list for a message that mentions nothing', async () => {
      const link = installFakeLink({ projectFiles: () => files, send: () => 'u1' })
      const host = render()
      typeInto(input(host), 'mail me at a@b.com')
      press(input(host), 'Enter')
      await settle()
      expect(link.argsOf('send')).toHaveLength(1)
      expect(link.argsOf('projectFiles')).toHaveLength(0)
    })

    it('opens the menu with the @ button', async () => {
      installFakeLink({ projectFiles: () => files })
      const host = render()
      click(host.querySelector('[data-testid="prompt-mention"]')!)
      await settle()
      expect(input(host).value).toBe('@')
      expect(host.querySelector('[data-testid="claude-mention-menu"]')).not.toBeNull()
      click(host.querySelector('[data-testid="prompt-mention"]')!)
      expect(input(host).value).toBe('')
    })
  })

  describe('the computer editor context', () => {
    it('is off by default and goes with the message once it is turned on, staying on across reloads', async () => {
      const link = installFakeLink({ send: () => 'u1' })
      const host = render()
      const toggle = host.querySelector<HTMLElement>('.web-context-toggle')!
      expect(toggle.getAttribute('aria-pressed')).toBe('false')
      click(toggle)
      expect(toggle.getAttribute('aria-pressed')).toBe('true')
      expect(localStorage.getItem('walph.web.autoContext')).toBe('1')
      typeInto(input(host), 'what is open?')
      press(input(host), 'Enter')
      await settle()
      expect(link.argsOf('send')).toEqual([['w1', 'c1', { text: 'what is open?', images: [], autoContext: true }]])
    })

    it('starts on when the person left it on', () => {
      localStorage.setItem('walph.web.autoContext', '1')
      resetStore()
      localStorage.setItem('walph.web.autoContext', '1')
      set({ boot: 'ready', link: 'open', autoContext: true, desktops: [desktop('d1')] })
      const host = render()
      expect(host.querySelector('.web-context-toggle')?.getAttribute('aria-pressed')).toBe('true')
    })
  })

  describe('history and drafts', () => {
    it('walks the messages sent with the arrows and comes back to what was being typed', async () => {
      installFakeLink({ send: () => 'u' })
      const host = render()
      const box = input(host)
      for (const text of ['first', 'second']) {
        typeInto(box, text)
        press(box, 'Enter')
        await settle()
      }
      typeInto(box, 'draft')
      typeInto(box, '', 0)
      expect(press(box, 'ArrowUp')).toBe(true)
      expect(box.value).toBe('second')
      typeInto(box, 'second', 0)
      press(box, 'ArrowUp')
      expect(box.value).toBe('first')
      typeInto(box, 'first', 5)
      press(box, 'ArrowDown')
      expect(box.value).toBe('second')
      typeInto(box, 'second', 6)
      press(box, 'ArrowDown')
      expect(box.value).toBe('')
    })

    it('does not take the arrows when there is nothing sent yet', () => {
      installFakeLink()
      const host = render()
      expect(press(input(host), 'ArrowUp')).toBe(false)
    })

    it('keeps the draft in the browser storage', () => {
      installFakeLink()
      const first = render()
      typeInto(input(first), 'kept')
      flushDrafts()
      expect(localStorage.getItem('walph.web.drafts')).toContain('kept')
    })

    it('puts back into the box a message a rewind hands back', () => {
      installFakeLink()
      const host = render()
      set({ route: { name: 'conversation', desktopId: 'd1', workspaceId: 'w1', conversationId: 'c1' } })
      act(() => focusShownPrompt())
      expect(document.activeElement).toBe(input(host))
      act(() => void setPromptText(KEY, 'handed back'))
      expect(input(host).value).toBe('handed back')
    })
  })

  describe('images', () => {
    const png = (): File => new File(['x'], 'shot.png', { type: 'image/png' })

    it('adds a pasted image as a chip and sends it with the message', async () => {
      vi.mocked(prepareImage).mockResolvedValue({ mediaType: 'image/png', data: 'AAAA' })
      const link = installFakeLink({ send: () => 'u1' })
      const host = render()
      const event = new Event('paste', { bubbles: true, cancelable: true })
      Object.assign(event, { clipboardData: { files: [png()], getData: () => '' } })
      act(() => void input(host).dispatchEvent(event))
      await settle()
      expect(event.defaultPrevented).toBe(true)
      expect(host.querySelector('[data-kind="image"]')?.getAttribute('data-name')).toBe('shot.png')
      click(host.querySelector('[data-testid="claude-send"]')!)
      await settle()
      expect(link.argsOf('send')).toEqual([
        ['w1', 'c1', { text: '', images: [{ mediaType: 'image/png', data: 'AAAA' }] }]
      ])
    })

    it('lets the text of a paste through when an image comes along with it', async () => {
      vi.mocked(prepareImage).mockResolvedValue({ mediaType: 'image/png', data: 'AAAA' })
      installFakeLink()
      const host = render()
      const event = new Event('paste', { bubbles: true, cancelable: true })
      Object.assign(event, { clipboardData: { files: [png()], getData: () => 'some text' } })
      act(() => void input(host).dispatchEvent(event))
      await settle()
      expect(event.defaultPrevented).toBe(false)
    })

    it('adds an image dropped on the prompt, and tells when it cannot be read', async () => {
      vi.mocked(prepareImage)
        .mockResolvedValueOnce({ mediaType: 'image/png', data: 'AAAA' })
        .mockResolvedValueOnce(null)
      installFakeLink()
      const host = render()
      const prompt = host.querySelector('[data-testid="claude-prompt"]')!
      const drop = (file: File): void => {
        const event = new Event('drop', { bubbles: true, cancelable: true })
        Object.assign(event, { dataTransfer: { types: ['Files'], files: [file] } })
        act(() => void prompt.dispatchEvent(event))
      }
      drop(png())
      drop(new File(['x'], 'bad.png', { type: 'image/png' }))
      await settle()
      expect(host.querySelectorAll('[data-kind="image"]')).toHaveLength(1)
      expect(get().toasts[0]).toMatchObject({ tone: 'error', text: 'Não foi possível ler a imagem "bad.png".' })
    })

    it('shows the drop highlight while files are dragged over the prompt', () => {
      installFakeLink()
      const host = render()
      const prompt = host.querySelector('[data-testid="claude-prompt"]')!
      const enter = new Event('dragenter', { bubbles: true })
      Object.assign(enter, { dataTransfer: { types: ['Files'] } })
      act(() => void prompt.dispatchEvent(enter))
      expect(prompt.getAttribute('data-dragging')).toBe('true')
    })
  })

  describe('modes', () => {
    it('cycles into bypass with Shift+Tab only when the computer allows it', async () => {
      const link = installFakeLink({ setPermissionMode: () => undefined })
      const host = render({ allowBypass: true })
      const sequence: string[] = []
      for (let i = 0; i < 5; i++) {
        press(input(host), 'Tab', { shiftKey: true })
        await settle()
        sequence.push(String(link.argsOf('setPermissionMode').at(-1)?.[2]))
      }
      expect(sequence).toContain('bypassPermissions')
    })

    it('never cycles into bypass when it is not allowed', async () => {
      const link = installFakeLink({ setPermissionMode: () => undefined })
      const host = render()
      for (let i = 0; i < 6; i++) {
        press(input(host), 'Tab', { shiftKey: true })
        await settle()
      }
      expect(link.argsOf('setPermissionMode').map((args) => args[2])).not.toContain('bypassPermissions')
    })
  })
})
