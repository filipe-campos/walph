/** Runs `callback` after the next frame; a hidden tab gets no frames, so a timer backs it up. */
export function afterFrame(callback: () => void): void {
  let done = false
  const run = (): void => {
    if (done) return
    done = true
    callback()
  }
  requestAnimationFrame(run)
  setTimeout(run, 100)
}
