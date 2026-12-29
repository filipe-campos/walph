import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

interface FakePty {
  pid: number
  write: ReturnType<typeof vi.fn>
  kill: ReturnType<typeof vi.fn>
  emit(data: string): void
  exit(code: number, signal?: number): void
}

const pty = vi.hoisted(() => ({ spawned: [] as FakePty[], spawn: vi.fn(), failNext: false }))
const killPtysSyncAndSweep = vi.hoisted(() => vi.fn())

vi.mock('node-pty', () => ({
  spawn: (...args: unknown[]) => {
    pty.spawn(...args)
    if (pty.failNext) {
      pty.failNext = false
      throw new Error('ENOENT')
    }
    let onData: (data: string) => void = () => undefined
    let onExit: (e: { exitCode: number; signal?: number }) => void = () => undefined
    // node-pty reports a process killed by a signal as `exitCode: 0` plus the signal.
    const term: FakePty & { onData(cb: typeof onData): void; onExit(cb: typeof onExit): void } = {
      pid: 100 + pty.spawned.length,
      write: vi.fn(),
      kill: vi.fn(() => queueMicrotask(() => onExit({ exitCode: 0, signal: 1 }))),
      onData: (cb) => void (onData = cb),
      onExit: (cb) => void (onExit = cb),
      emit: (data) => onData(data),
      exit: (code, signal) => onExit({ exitCode: code, ...(signal === undefined ? {} : { signal }) })
    }
    pty.spawned.push(term)
    return term
  }
}))
vi.mock('../process/ptySession', () => ({ killPtysSyncAndSweep }))

const { cancelRemoteLogin, findLoginUrl, killRemoteLoginSync, startRemoteLogin, submitRemoteLoginCode } =
  await import('./remoteLogin')

const launch = { file: 'claude', args: ['auth', 'login'], env: { HOME: '/h' }, cwd: '/repo' }
const MANUAL = 'https://claude.ai/oauth/authorize?code=true&client_id=x&state=y'
const last = (): FakePty => {
  const term = pty.spawned.at(-1)
  if (!term) throw new Error('nothing spawned')
  return term
}

beforeEach(() => {
  vi.useFakeTimers()
  pty.spawned.length = 0
})

afterEach(() => {
  killRemoteLoginSync()
  vi.useRealTimers()
})

describe('findLoginUrl', () => {
  it('prefers the page that ends with a code over the localhost redirect', () => {
    const output = `Opening https://claude.ai/oauth/authorize?redirect_uri=http%3A%2F%2Flocalhost%3A5\r\n\u001b[1mor visit ${MANUAL}\u001b[0m\r\nPaste code here if prompted >`
    expect(findLoginUrl(output)).toBe(MANUAL)
  })

  it('takes the last URL when none asks for a code, and nothing without one', () => {
    expect(findLoginUrl('a https://a.example/x b https://b.example/y')).toBe('https://b.example/y')
    expect(findLoginUrl('no link here')).toBeNull()
  })
})

async function started(
  onSignedIn = vi.fn()
): Promise<{ loginId: string; term: FakePty; onSignedIn: typeof onSignedIn }> {
  const pending = startRemoteLogin(launch, onSignedIn)
  const term = last()
  term.emit(MANUAL)
  await vi.advanceTimersByTimeAsync(1000)
  const { loginId, url } = await pending
  expect(url).toBe(MANUAL)
  return { loginId, term, onSignedIn }
}

describe('remote login', () => {
  it('runs the CLI in a wide hidden terminal and hands over the sign-in page', async () => {
    const pending = startRemoteLogin(launch, vi.fn())
    expect(pty.spawn).toHaveBeenLastCalledWith(
      'claude',
      ['auth', 'login'],
      expect.objectContaining({ cols: 2000, cwd: '/repo', env: expect.objectContaining({ HOME: '/h' }) })
    )
    if (process.platform !== 'win32')
      expect(pty.spawn.mock.calls.at(-1)?.[2]).toMatchObject({ env: { BROWSER: '/usr/bin/true' } })
    last().emit(`Visit ${MANUAL.slice(0, 30)}`)
    last().emit(`${MANUAL.slice(30)}\r\n`)
    await vi.advanceTimersByTimeAsync(1000)
    await expect(pending).resolves.toEqual({ loginId: expect.any(String), url: MANUAL })
  })

  it('types the code back and reports a successful sign-in', async () => {
    const { loginId, term, onSignedIn } = await started()
    const submitted = submitRemoteLoginCode(loginId, '  abc#123 ')
    expect(term.write).toHaveBeenCalledWith('abc#123\r')
    term.exit(0)
    await expect(submitted).resolves.toBeUndefined()
    expect(onSignedIn).toHaveBeenCalledTimes(1)
    await expect(submitRemoteLoginCode(loginId, 'again')).rejects.toThrow()
  })

  it('a code for another sign-in, a bad code or one the CLI refuses never signs in', async () => {
    const { loginId, term, onSignedIn } = await started()
    await expect(submitRemoteLoginCode('other', 'code')).rejects.toThrow()
    await expect(submitRemoteLoginCode(loginId, 'bad\u0003code')).rejects.toThrow()
    await expect(submitRemoteLoginCode(loginId, 42)).rejects.toThrow()
    expect(term.write).not.toHaveBeenCalled()
    const submitted = submitRemoteLoginCode(loginId, 'wrong')
    term.exit(1)
    await expect(submitted).rejects.toThrow()
    expect(onSignedIn).not.toHaveBeenCalled()
  })

  it('a CLI still working after the wait leaves the result to the account check', async () => {
    const { loginId } = await started()
    const submitted = submitRemoteLoginCode(loginId, 'slow')
    await vi.advanceTimersByTimeAsync(10_000)
    await expect(submitted).resolves.toBeUndefined()
  })

  it('a CLI that finishes on its own has no page to open', async () => {
    const onSignedIn = vi.fn()
    const pending = startRemoteLogin(launch, onSignedIn)
    last().exit(0)
    await expect(pending).resolves.toEqual({ loginId: expect.any(String), url: null })
    expect(onSignedIn).toHaveBeenCalled()
  })

  it('fails when the CLI exits with an error, prints no page or does not start', async () => {
    const failed = startRemoteLogin(launch, vi.fn())
    last().exit(1)
    await expect(failed).rejects.toThrow()

    const onSignedIn = vi.fn()
    const silent = startRemoteLogin(launch, onSignedIn)
    const assertion = expect(silent).rejects.toThrow()
    await vi.advanceTimersByTimeAsync(30_000)
    await assertion
    expect(last().kill).toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(0)
    expect(onSignedIn).not.toHaveBeenCalled()

    pty.failNext = true
    await expect(startRemoteLogin(launch, vi.fn())).rejects.toThrow()
  })

  it('a killed CLI is never a sign-in: cancel, replaced, deadline', async () => {
    const first = await started()
    cancelRemoteLogin('someone else')
    expect(first.term.kill).not.toHaveBeenCalled()
    cancelRemoteLogin(first.loginId)
    expect(first.term.kill).toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(0)
    expect(first.onSignedIn).not.toHaveBeenCalled()
    await expect(submitRemoteLoginCode(first.loginId, 'code')).rejects.toThrow()

    const second = await started()
    const third = await started()
    expect(second.term.kill).toHaveBeenCalled()
    await expect(submitRemoteLoginCode(second.loginId, 'code')).rejects.toThrow()
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(third.term.kill).toHaveBeenCalled()
    expect([second, third].some((r) => r.onSignedIn.mock.calls.length > 0)).toBe(false)
  })

  it('a sign-in cancelled before its page showed up reports that, not an empty result', async () => {
    const pending = startRemoteLogin(launch, vi.fn())
    const assertion = expect(pending).rejects.toThrow()
    const replaced = startRemoteLogin(launch, vi.fn())
    await assertion
    last().exit(0)
    await expect(replaced).resolves.toMatchObject({ url: null })
  })

  it('a code typed while the sign-in is cancelled fails', async () => {
    const { loginId } = await started()
    const submitted = submitRemoteLoginCode(loginId, 'late')
    cancelRemoteLogin(loginId)
    await expect(submitted).rejects.toThrow()
  })

  it('quitting kills the CLI and whatever it started, once', async () => {
    const { term } = await started()
    killRemoteLoginSync()
    expect(killPtysSyncAndSweep).toHaveBeenCalledWith([term])
    killRemoteLoginSync()
    expect(killPtysSyncAndSweep).toHaveBeenCalledTimes(1)
  })
})
