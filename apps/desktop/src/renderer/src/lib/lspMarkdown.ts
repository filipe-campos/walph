// Markdown of the LSP documentation (hover, completion, signature help) → DOM. The text comes from the server (and,
// through it, from third-party code comments): see `markupToHtml`. The click opens only `http(s)` in the browser.
import type { LspMarkup } from '@shared/types'
import { highlightCodeBlocks, isExternalHref, markupToHtml } from '@ui/lib/markdownHtml'
import { loadMarkdownLibs, markdownLibs } from '@ui/lib/markdownLibs'

/** `.lsp-doc` element with the rendered markdown; `http(s)` links open in the browser. */
export function renderMarkup(markup: LspMarkup, docPath?: string): HTMLElement {
  const el = document.createElement('div')
  el.className = 'lsp-doc'
  el.innerHTML = markupToHtml(markup)
  highlightCodeBlocks(el, docPath)
  if (!markdownLibs() && markup.kind === 'markdown') {
    void loadMarkdownLibs()
      .then(() => {
        el.innerHTML = markupToHtml(markup)
        highlightCodeBlocks(el, docPath)
      })
      .catch(() => {})
  }
  el.addEventListener('click', (event) => {
    const link = (event.target as Element | null)?.closest('a')
    if (!link) return
    event.preventDefault()
    const href = link.getAttribute('data-href')
    if (href && isExternalHref(href)) void window.api.window.openExternal(href)
  })
  return el
}

/** `true` if the documentation has no content to show. */
export function isEmptyMarkup(markup: LspMarkup | undefined): boolean {
  return !markup || markup.value.trim() === ''
}
