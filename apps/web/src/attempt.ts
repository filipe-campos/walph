import { errorText } from './lib/errors'
import { notify } from './toasts'

interface AttemptOptions {
  /** Builds the toast from the failure text (a `t()` template, resolved when it fails). */
  format?: (message: string) => string
  /** No toast: the caller handles the failure (or it is expected). */
  quiet?: boolean | ((err: unknown) => boolean)
  /** Runs first on failure (undo an optimistic change). */
  onError?: (err: unknown) => void
}

/** Runs `fn`; a failure becomes a toast and `fallback` (`undefined` by default). */
export function attempt<T>(fn: () => T | Promise<T>, options: AttemptOptions & { fallback: T }): Promise<T>
export function attempt<T>(fn: () => T | Promise<T>, options?: AttemptOptions): Promise<T | undefined>
export async function attempt<T>(
  fn: () => T | Promise<T>,
  options: AttemptOptions & { fallback?: T } = {}
): Promise<T | undefined> {
  try {
    return await fn()
  } catch (err) {
    options.onError?.(err)
    const quiet = typeof options.quiet === 'function' ? options.quiet(err) : options.quiet
    if (!quiet) {
      const message = errorText(err)
      notify(options.format ? options.format(message) : message, 'error')
    }
    return options.fallback
  }
}
