// `claude auth login` for a paired device: it runs in a hidden pty on the computer, the device gets the sign-in page and
// types back the code that page shows. One at a time: the credentials belong to the computer, not to a window.

import { randomUUID } from 'node:crypto'
import * as pty from 'node-pty'
import { t } from '@shared/i18n'
import { hasControl, stripAnsi } from '@shared/controlChars'
import type { RemoteLoginStarted } from '@shared/remote/types'
import { killPtysSyncAndSweep } from '../process/ptySession'
import { UserError } from '../errors'

export interface LoginLaunch {
  file: string
  args: string[]
  env: Record<string, string>
  cwd: string
}

interface LoginRun {
  id: string
  term: pty.IPty
  output: string
  exited: boolean
  /** Exited by itself with code 0; a killed CLI also reports code 0 (with the signal), which is not a sign-in. */
  succeeded: boolean
  /** Ended from here (cancel, replaced, deadline): whatever the CLI reports afterwards is not a sign-in. */
  disposed: boolean
  changed: Set<() => void>
  lifetime: NodeJS.Timeout
}

const MAX_OUTPUT_CHARS = 64 * 1024
// Wide enough for the sign-in URL (several hundred characters) to come out on a single line.
const COLUMNS = 2000
const URL_DEADLINE_MS = 30_000
// The URL is printed in chunks: the one read right after the first match may still be cut.
const URL_SETTLE_MS = 750
const SUBMIT_DEADLINE_MS = 10_000
// Nobody finishing the sign-in within this time: the CLI would wait forever.
const LIFETIME_MS = 10 * 60_000
const MAX_CODE_CHARS = 1024

let current: LoginRun | null = null

const URL_RE = /https:\/\/[^\s"'<>`]+/g

/**
 * The sign-in page in the CLI output. The one that ends with a code to paste (`code=true`) wins over the one that
 * redirects to `localhost`, which only works in a browser on the computer.
 */
export function findLoginUrl(output: string): string | null {
  const urls = (stripAnsi(output).match(URL_RE) ?? []).flatMap((raw) => {
    try {
      return [new URL(raw).toString()]
    } catch {
      return []
    }
  })
  return urls.find((url) => new URL(url).searchParams.get('code') === 'true') ?? urls.at(-1) ?? null
}

function notify(run: LoginRun): void {
  for (const listener of [...run.changed]) listener()
}

/** Resolves when `ready` holds (re-checked on every output, exit and dispose) or after `ms` (then with `false`). */
function waitFor(run: LoginRun, ms: number, ready: () => boolean): Promise<boolean> {
  if (ready()) return Promise.resolve(true)
  return new Promise((resolve) => {
    const finish = (value: boolean): void => {
      clearTimeout(timer)
      run.changed.delete(check)
      resolve(value)
    }
    const check = (): void => {
      if (ready()) finish(true)
    }
    const timer = setTimeout(() => finish(false), ms)
    run.changed.add(check)
  })
}

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

function dispose(run: LoginRun): void {
  run.disposed = true
  clearTimeout(run.lifetime)
  if (current === run) current = null
  if (!run.exited) {
    try {
      run.term.kill()
    } catch {
      // already gone
    }
  }
  notify(run)
}

// The CLI opens the sign-in page in the computer's browser too; a no-op `BROWSER` keeps it shut where the CLI honours
// it (the page printed for the device is the same either way).
const headlessEnv = (env: Record<string, string>): Record<string, string> =>
  process.platform === 'win32' ? env : { ...env, BROWSER: '/usr/bin/true' }

/**
 * Starts the sign-in (ending the previous one) and resolves with the page to open on the device, or `url: null` when
 * the CLI finished without one. `onSignedIn` runs when the CLI exits successfully, however long after.
 */
export async function startRemoteLogin(launch: LoginLaunch, onSignedIn: () => void): Promise<RemoteLoginStarted> {
  if (current) dispose(current)
  let term: pty.IPty
  try {
    term = pty.spawn(launch.file, launch.args, {
      name: 'xterm-256color',
      cols: COLUMNS,
      rows: 50,
      cwd: launch.cwd,
      env: headlessEnv(launch.env)
    })
  } catch (err) {
    throw new UserError(t().remote.host.loginFailed, { cause: err })
  }
  const run: LoginRun = {
    id: randomUUID(),
    term,
    output: '',
    exited: false,
    succeeded: false,
    disposed: false,
    changed: new Set(),
    lifetime: setTimeout(() => dispose(run), LIFETIME_MS)
  }
  run.lifetime.unref()
  current = run
  term.onData((data) => {
    run.output = (run.output + data).slice(-MAX_OUTPUT_CHARS)
    notify(run)
  })
  term.onExit(({ exitCode, signal }) => {
    run.exited = true
    run.succeeded = exitCode === 0 && !signal && !run.disposed
    clearTimeout(run.lifetime)
    if (current === run) current = null
    notify(run)
    if (run.succeeded) onSignedIn()
  })

  const found = await waitFor(
    run,
    URL_DEADLINE_MS,
    () => run.exited || run.disposed || findLoginUrl(run.output) !== null
  )
  if (found && !run.exited && !run.disposed) await delay(URL_SETTLE_MS)
  if (run.disposed) throw new UserError(t().remote.host.loginNotRunning)
  const url = findLoginUrl(run.output)
  if (url && !run.exited) return { loginId: run.id, url }
  if (run.succeeded) return { loginId: run.id, url: null }
  dispose(run)
  throw new UserError(t().remote.host.loginFailed)
}

/** Types the code into the sign-in `loginId` and waits a little for the CLI to finish with it. */
export async function submitRemoteLoginCode(loginId: unknown, code: unknown): Promise<void> {
  const run = current
  if (!run || run.id !== loginId) throw new UserError(t().remote.host.loginNotRunning)
  const trimmed = typeof code === 'string' ? code.trim() : ''
  if (!trimmed || trimmed.length > MAX_CODE_CHARS || hasControl(trimmed))
    throw new UserError(t().remote.host.badRequest)
  run.term.write(`${trimmed}\r`)
  await waitFor(run, SUBMIT_DEADLINE_MS, () => run.exited || run.disposed)
  if (run.disposed && !run.succeeded) throw new UserError(t().remote.host.loginNotRunning)
  if (run.exited && !run.succeeded) throw new UserError(t().remote.host.loginFailed)
}

/** Ends the sign-in `loginId`; another device's newer one is left alone. */
export function cancelRemoteLogin(loginId: unknown): void {
  const run = current
  if (run !== null && run.id === loginId) dispose(run)
}

/** `will-quit`: the CLI and whatever it started die with the app. */
export function killRemoteLoginSync(): void {
  const run = current
  if (!run) return
  current = null
  run.disposed = true
  clearTimeout(run.lifetime)
  killPtysSyncAndSweep([run.term])
}
