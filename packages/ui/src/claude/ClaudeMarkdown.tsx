import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { t } from '@shared/i18n'
import { parseFileRef, parseHref, type LinkTarget } from './lib/claudePaths'
import { highlightCodeBlocks, markupToHtml, splitMarkdownBlocks } from '../lib/markdownHtml'
import { renderDiagrams } from '../lib/markdownDiagrams'
import { loadMarkdownLibs, markdownLibs } from '../lib/markdownLibs'
import { useUiHost, type UiHost } from '../host'
import { useClaudeHost, type ClaudeHost } from './claudeHost'

// HTML already sanitized per block text: remounting a panel (or reviewing a conversation) reprocesses nothing.
const HTML_CACHE_MAX = 400
const htmlCache = new Map<string, string>()

// Model content: strict mode (only `language-*` in class; no id/role/data-*/aria-*).
const markdown = (text: string): string => markupToHtml({ kind: 'markdown', value: text }, { strict: true })

function blockHtml(text: string, ready: boolean): string {
  if (!ready) return markdown(text)
  const hit = htmlCache.get(text)
  if (hit !== undefined) return hit
  const html = markdown(text)
  if (htmlCache.size >= HTML_CACHE_MAX) htmlCache.delete(htmlCache.keys().next().value!)
  htmlCache.set(text, html)
  return html
}

/** Where a link leads: an external one needs no folder, a file one needs the folder it is relative to. */
function targetOf(href: string | null, root: string | null): LinkTarget | null {
  const target = href ? parseHref(href, root ?? '') : null
  return target?.kind === 'file' && !root ? null : target
}

/** Clickable element that is not an `<a href>`: enters the tab order and is announced as a link. */
function makeLink(node: HTMLElement): void {
  node.tabIndex = 0
  node.setAttribute('role', 'link')
}

function labelCopyButton(button: HTMLElement): void {
  const label = t().claude.markdown.copyCode
  button.title = label
  button.setAttribute('aria-label', label)
}

/** "Copy" on each closed code block (our button, created here: nothing comes from the model's HTML). */
function addCopyButtons(root: HTMLElement): void {
  for (const pre of root.querySelectorAll('pre')) {
    if (pre.querySelector(':scope > .claude-code-copy')) continue
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'claude-code-copy'
    labelCopyButton(button)
    const icon = document.createElement('i')
    icon.className = 'codicon codicon-copy'
    icon.setAttribute('aria-hidden', 'true')
    button.append(icon)
    pre.append(button)
  }
}

/** A top-level markdown block. Memoized by text: the closed blocks of a response being generated are not redone. */
const MarkdownBlock = memo(function MarkdownBlock({
  text,
  root,
  ready,
  highlight
}: {
  text: string
  root: string | null
  ready: boolean
  highlight: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const html = useMemo(() => blockHtml(text, ready), [text, ready])
  const { locale, themeKind } = useUiHost()
  const { openPath } = useClaudeHost()

  // The buttons are imperative DOM: when the language changes, the label already written must be redone.
  useLayoutEffect(() => {
    for (const button of ref.current?.querySelectorAll<HTMLElement>('.claude-code-copy') ?? []) labelCopyButton(button)
  }, [locale])

  // After each new HTML: highlights the blocks (only the closed ones) and marks the clickable paths (only data
  // attributes we compute ourselves; nothing from the model's text becomes an attribute).
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    if (highlight) {
      highlightCodeBlocks(el)
      addCopyButtons(el)
      void renderDiagrams(el, themeKind)
    }
    // Links (the `href` was removed by the sanitizer and kept in `data-href`): focusable and activatable with Enter.
    // Without a way to open files (the web app), only the external ones lead anywhere.
    for (const link of el.querySelectorAll<HTMLElement>('a[data-href]')) {
      const leads = !!openPath || targetOf(link.getAttribute('data-href'), root)?.kind === 'external'
      link.classList.toggle('claude-link-inert', !leads)
      if (leads) makeLink(link)
    }
    if (!root || !openPath) return
    for (const node of el.querySelectorAll<HTMLElement>('code, a:not([data-href])')) {
      if (node.closest('pre')) continue
      const fileRef = parseFileRef(node.textContent, root)
      if (!fileRef) continue
      node.classList.add('claude-file-link')
      makeLink(node)
      node.dataset.path = fileRef.path
      if (fileRef.line) node.dataset.line = String(fileRef.line)
      if (fileRef.column) node.dataset.column = String(fileRef.column)
    }
  }, [html, root, openPath, highlight, themeKind])

  // Sanitized by DOMPurify in `markupToHtml`.
  return <div ref={ref} className="claude-md-block" dangerouslySetInnerHTML={{ __html: html }} />
})

/** Click or Enter: copies the code block, opens the external link or the file path under the target. */
function activate(
  target: Element | null,
  event: { preventDefault(): void },
  { copyText, openExternal }: UiHost,
  { root, openPath }: ClaudeHost
): void {
  const copy = target?.closest<HTMLElement>('.claude-code-copy')
  if (copy) {
    event.preventDefault()
    const code = copy.closest('pre')?.querySelector('code')
    void copyText(code?.textContent ?? copy.closest('pre')?.textContent ?? '').then((ok) => {
      if (!ok) return
      const icon = copy.querySelector('i')
      if (!icon) return
      icon.className = 'codicon codicon-check'
      copy.classList.add('done')
      setTimeout(() => {
        icon.className = 'codicon codicon-copy'
        copy.classList.remove('done')
      }, 1500)
    })
    return
  }
  const link = target?.closest<HTMLElement>('a[data-href]')
  if (link) {
    event.preventDefault()
    const target = targetOf(link.getAttribute('data-href'), root)
    if (target?.kind === 'external') openExternal(target.url)
    else if (target) openPath?.(target.ref.path, target.ref.line, target.ref.column)
    return
  }
  const file = target?.closest<HTMLElement>('.claude-file-link')
  if (file?.dataset.path) {
    event.preventDefault()
    openPath?.(
      file.dataset.path,
      file.dataset.line ? Number(file.dataset.line) : undefined,
      file.dataset.column ? Number(file.dataset.column) : undefined
    )
  }
}

const LIVE_THROTTLE_MS = 100

/**
 * Claude's markdown (untrusted content): goes through the same DOMPurify as the LSP docs (no images, no `href`),
 * `http(s)`/`mailto` links open in the browser and file paths (links or `code`) open in the editor. While generating,
 * the text is reprocessed at most every 100 ms and only the tail (the last block) is redone: closed blocks are
 * processed once.
 */
export const ClaudeMarkdown = memo(function ClaudeMarkdown({ text, live }: { text: string; live?: boolean }) {
  const ui = useUiHost()
  const claude = useClaudeHost()
  const { root } = claude
  const [ready, setReady] = useState(() => !!markdownLibs())
  useEffect(() => {
    if (ready) return
    let on = true
    void loadMarkdownLibs()
      .then(() => on && setReady(true))
      .catch(() => {})
    return () => {
      on = false
    }
  }, [ready])

  // Throttle (not debounce): the stream never stops for 100 ms, so a debounce would not update until the end.
  const [throttled, setThrottled] = useState(text)
  const latest = useRef(text)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => {
    latest.current = text
    if (!live || timer.current) return
    timer.current = setTimeout(() => {
      timer.current = undefined
      setThrottled(latest.current)
    }, LIVE_THROTTLE_MS)
  }, [text, live])
  useEffect(() => () => clearTimeout(timer.current), [])
  const value = live ? throttled : text

  const blocks = useMemo(
    () => (live && ready ? splitMarkdownBlocks(value) : { closed: [] as string[], tail: value }),
    [value, live, ready]
  )

  return (
    <div
      className="lsp-doc claude-markdown"
      onClick={(event) => activate(event.target as Element | null, event, ui, claude)}
      onKeyDown={(event) => {
        // Enter activates the focused link/path, like the click.
        if (event.key === 'Enter' && !event.nativeEvent.isComposing)
          activate(event.target as Element | null, event, ui, claude)
      }}
    >
      {blocks.closed.map((block, i) => (
        <MarkdownBlock key={i} text={block} root={root} ready={ready} highlight />
      ))}
      <MarkdownBlock text={blocks.tail} root={root} ready={ready} highlight={!live} />
    </div>
  )
})
