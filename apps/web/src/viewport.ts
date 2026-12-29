/**
 * Keeps `--app-height` at the visible height: with the on-screen keyboard up, iOS Safari shrinks the visual viewport
 * but not the layout one, which would leave the prompt hidden behind the keyboard.
 */
export function startViewport(): () => void {
  const viewport = window.visualViewport
  if (!viewport) return () => undefined
  const update = (): void => {
    document.documentElement.style.setProperty('--app-height', `${viewport.height}px`)
    // The browser scrolls the page to reveal a focused field; the app scrolls inside its own panes.
    if (window.scrollY !== 0) window.scrollTo(0, 0)
  }
  update()
  viewport.addEventListener('resize', update)
  viewport.addEventListener('scroll', update)
  return () => {
    viewport.removeEventListener('resize', update)
    viewport.removeEventListener('scroll', update)
  }
}
