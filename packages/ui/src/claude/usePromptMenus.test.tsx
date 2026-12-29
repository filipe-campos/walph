import { afterEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import type { ClaudeSlashCommand } from '@shared/types'
import { settle, unmountAll } from '../test/dom'
import { renderHook } from '../test/renderHook'
import { usePromptMenus } from './usePromptMenus'

const commands: ClaudeSlashCommand[] = [
  { name: 'review', description: 'Review', argumentHint: '', scope: 'builtin' },
  { name: 'ship', description: 'Ship', argumentHint: '', scope: 'project' }
]
const files = { files: ['a.ts', 'src/b.ts'], folders: ['src/'] }

type Props = Parameters<typeof usePromptMenus>[0]

function setup(over: Partial<Props> = {}) {
  const props: Props = {
    commands,
    text: '',
    caret: 0,
    loadCommands: vi.fn(() => Promise.resolve(null)),
    loadFiles: vi.fn(() => Promise.resolve(files)),
    ...over
  }
  const hook = renderHook((p: Props) => usePromptMenus(p), props)
  return { hook, props }
}

afterEach(unmountAll)

describe('usePromptMenus', () => {
  it('opens no menu on plain text and loads nothing', async () => {
    const { hook, props } = setup({ text: 'hello', caret: 5 })
    await settle()
    expect(hook.current.menu).toBeNull()
    expect(props.loadFiles).not.toHaveBeenCalled()
    expect(props.loadCommands).not.toHaveBeenCalled()
  })

  it('opens the commands menu on a slash, rereading the list on open', async () => {
    const fresh = vi.fn(() =>
      Promise.resolve([...commands, { name: 'new', description: '', argumentHint: '', scope: 'user' as const }])
    )
    const { hook } = setup({ text: '/', caret: 1, loadCommands: fresh })
    await settle()
    expect(fresh).toHaveBeenCalledTimes(1)
    const menu = hook.current.menu
    expect(menu?.kind).toBe('slash')
    expect(menu?.kind === 'slash' && menu.items.some((c) => c.name === 'new')).toBe(true)
  })

  it('keeps the list it was given when the reread fails', async () => {
    const { hook } = setup({ text: '/rev', caret: 4, loadCommands: () => Promise.resolve(null) })
    await settle()
    expect(hook.current.menu?.items.map((c) => ('name' in c ? c.name : ''))).toEqual(['review'])
  })

  it('opens the files menu on an @ and loads the files once it opens', async () => {
    const { hook, props } = setup({ text: 'see @src', caret: 8 })
    await settle()
    expect(props.loadFiles).toHaveBeenCalledTimes(1)
    const menu = hook.current.menu
    expect(menu?.kind).toBe('mention')
    expect(menu?.items.map((c) => ('path' in c ? c.path : ''))).toEqual(['src/', 'src/b.ts'])
  })

  it('has no files menu without a folder', async () => {
    const { hook } = setup({ text: '@', caret: 1, loadFiles: null })
    await settle()
    expect(hook.current.menu).toBeNull()
  })

  it('closes the menu until the text changes', async () => {
    const { hook } = setup({ text: '/', caret: 1 })
    await settle()
    expect(hook.current.menu).not.toBeNull()
    act(() => hook.current.dismissMenu())
    expect(hook.current.menu).toBeNull()
    hook.rerender({
      ...({} as Props),
      commands,
      text: '/r',
      caret: 2,
      loadCommands: () => Promise.resolve(null),
      loadFiles: null
    })
    await settle()
    expect(hook.current.menu).not.toBeNull()
  })

  it('tells how to add command files only when asked to and there are none', async () => {
    const onlyBuiltin = [commands[0]]
    const withHint = setup({ commands: onlyBuiltin, text: '/', caret: 1 })
    await settle()
    expect(withHint.hook.current.menu?.kind === 'slash' && withHint.hook.current.menu.hasCustom).toBe(false)
    unmountAll()
    const withoutHint = setup({ commands: onlyBuiltin, text: '/', caret: 1, customHint: false })
    await settle()
    expect(withoutHint.hook.current.menu?.kind === 'slash' && withoutHint.hook.current.menu.hasCustom).toBe(true)
  })

  it('treats a path in the middle of the text as text, not a command', async () => {
    const { hook } = setup({ text: 'see /tmp/x', caret: 10 })
    await settle()
    expect(hook.current.slashToken).toBeNull()
    expect(hook.current.menu).toBeNull()
  })

  it('exposes the segments that highlight a known command', async () => {
    const { hook } = setup({ text: '/review now', caret: 11 })
    await settle()
    expect(hook.current.segments).toEqual([
      { text: '/review', kind: 'command' },
      { text: ' now', kind: 'text' }
    ])
  })
})
