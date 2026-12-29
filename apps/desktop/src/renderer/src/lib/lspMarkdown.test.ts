import { beforeAll, describe, expect, it, vi } from 'vitest'
import { isEmptyMarkup, renderMarkup } from './lspMarkdown'
import { loadMarkdownLibs } from '@ui/lib/markdownLibs'
import { installFakeApi } from '../test/fakeApi'

beforeAll(async () => {
  await loadMarkdownLibs()
})

describe('renderMarkup', () => {
  it('opens only http(s) links in the browser and cancels the navigation', () => {
    const open = vi.fn()
    installFakeApi({ window: { openExternal: open } })
    const el = renderMarkup({ kind: 'markdown', value: '[a](https://example.com) [b](file:///etc/passwd)' })
    document.body.append(el)
    const [a, b] = el.querySelectorAll('a')
    const clickA = new MouseEvent('click', { bubbles: true, cancelable: true })
    a.dispatchEvent(clickA)
    expect(clickA.defaultPrevented).toBe(true)
    expect(open).toHaveBeenCalledWith('https://example.com')
    open.mockClear()
    b.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    expect(open).not.toHaveBeenCalled()
    el.remove()
  })
})

describe('isEmptyMarkup', () => {
  it('detects empty documentation', () => {
    expect(isEmptyMarkup(undefined)).toBe(true)
    expect(isEmptyMarkup({ kind: 'markdown', value: ' \n' })).toBe(true)
    expect(isEmptyMarkup({ kind: 'markdown', value: 'x' })).toBe(false)
  })
})

describe('code highlighting', () => {
  it('paints the block with the theme classes, without interpreting the text as HTML', async () => {
    const { HighlightStyle, syntaxHighlighting } = await import('@codemirror/language')
    const { tags } = await import('@lezer/highlight')
    const { setHighlightTheme, languageForFence } = await import('@ui/lib/codeHighlight')
    const style = HighlightStyle.define([{ tag: tags.keyword, color: 'red' }])
    setHighlightTheme(syntaxHighlighting(style))
    await languageForFence('typescript')!.load()
    const el = renderMarkup({ kind: 'markdown', value: '```typescript\nconst a = "<b>x</b>"\n```' })
    const code = el.querySelector('pre > code')!
    expect(code.querySelector('.' + style.style([tags.keyword])!)?.textContent).toBe('const')
    expect(code.querySelector('b')).toBeNull()
    expect(code.textContent).toBe('const a = "<b>x</b>"\n')
  })

  it('without a language in the fence uses the file one; an unknown language stays plain text', async () => {
    const { HighlightStyle, syntaxHighlighting } = await import('@codemirror/language')
    const { tags } = await import('@lezer/highlight')
    const { setHighlightTheme, languageForFence } = await import('@ui/lib/codeHighlight')
    setHighlightTheme(syntaxHighlighting(HighlightStyle.define([{ tag: tags.keyword, color: 'red' }])))
    await languageForFence('ts')!.load()
    const withDefault = renderMarkup({ kind: 'markdown', value: '```\nconst a = 1\n```' }, '/x/a.ts')
    expect(withDefault.querySelector('pre > code span')).not.toBeNull()
    const unknown = renderMarkup({ kind: 'markdown', value: '```nothing\nconst a = 1\n```' }, '/x/a.ts')
    expect(unknown.querySelector('pre > code span')).toBeNull()
  })
})
