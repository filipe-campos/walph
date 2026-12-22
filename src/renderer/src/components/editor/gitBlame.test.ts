import { EditorSelection } from '@codemirror/state'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GitBlame } from '@shared/types'
import { mountEditor, unmountEditors } from '../../test/editorHarness'
import { bindBlameHost, blameEffectsOf, gitBlame, setBlame } from './gitBlame'

const DOC = 'one\ntwo\nthree'
const data: GitBlame = {
  commits: [{ hash: 'a'.repeat(40), author: 'Ana', date: 1_700_000_000, summary: 'first', uncommitted: false }],
  lines: [0, 0, 0]
} as unknown as GitBlame

const commitMessage = vi.fn<(hash: string) => Promise<string | null>>()
const showCommit = vi.fn()

beforeEach(() => {
  vi.useFakeTimers()
  commitMessage.mockResolvedValue('full message')
  bindBlameHost({ commitMessage, showCommit })
})

afterEach(() => {
  unmountEditors()
  vi.useRealTimers()
  commitMessage.mockReset()
})

function setup(anchor = 0) {
  const editor = mountEditor({ doc: DOC, extensions: [gitBlame()], selection: { anchor }, path: null })
  editor.view.dispatch({ effects: setBlame.of({ data, base: DOC.split('\n') }) })
  return editor.view
}

const inline = (view: ReturnType<typeof setup>): HTMLElement | null => view.dom.querySelector('.cm-blame-inline')

describe('inline blame', () => {
  it('shows one annotation on the cursor line only', () => {
    const view = setup()
    expect(view.dom.querySelectorAll('.cm-blame-inline')).toHaveLength(1)
    expect(inline(view)?.textContent).toContain('Ana')
  })

  it('keeps the same DOM node while the cursor moves to a line with the same text', () => {
    const view = setup()
    const before = inline(view)
    view.dispatch({ selection: EditorSelection.cursor(5) })
    expect(inline(view)).toBe(before)
  })

  it('hides while the line is being edited and returns after the recompute', async () => {
    const view = setup()
    view.dispatch({ changes: { from: 3, insert: 'x' }, selection: EditorSelection.cursor(4) })
    expect(inline(view)).toBeNull()
    await vi.advanceTimersByTimeAsync(400)
    expect(inline(view)).not.toBeNull()
  })

  it('mousedown puts the caret at the end of the line and focuses the editor', () => {
    const view = setup()
    const focus = vi.spyOn(view, 'focus')
    const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    inline(view)!.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
    expect(view.state.selection.main.head).toBe(3)
    expect(focus).toHaveBeenCalled()
  })

  it('hover tooltip never takes focus and caches the message by hash', async () => {
    const view = setup()
    for (let i = 0; i < 2; i++) {
      inline(view)!.dispatchEvent(new MouseEvent('mouseenter'))
      await vi.advanceTimersByTimeAsync(400)
      const tip = document.querySelector('.blame-hover')!
      const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
      tip.querySelector('button')!.dispatchEvent(down)
      expect(down.defaultPrevented).toBe(true)
      view.dispatch({ effects: setBlame.of({ data, base: DOC.split('\n') }) })
    }
    expect(commitMessage).toHaveBeenCalledTimes(1)
  })

  it('mirrors reproduce the blame', () => {
    const view = setup()
    expect(blameEffectsOf(view.state)).toHaveLength(1)
  })
})
