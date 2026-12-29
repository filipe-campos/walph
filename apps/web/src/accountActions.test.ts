import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  askLogout,
  closeLogin,
  dismissLogout,
  logout,
  openLogin,
  setLoginEmail,
  setLoginMethod,
  startLogin,
  submitLoginCode
} from './accountActions'
import { RpcError } from './remote/socket'
import { get, set } from './store'
import { installFakeLink, resetStore, settle } from './test/helpers'

const scope = { desktopId: 'd1', workspaceId: 'w1' }

beforeEach(() => {
  resetStore()
  set({ boot: 'ready', link: 'open' })
})
afterEach(resetStore)

describe('sign in', () => {
  it('starts on the choice of method and takes the e-mail only for SSO', async () => {
    const link = installFakeLink({ loginStart: () => ({ loginId: 'l1', url: 'https://claude.ai/login' }) })
    openLogin(scope)
    setLoginMethod('console')
    setLoginEmail('me@corp.com')
    await startLogin()
    expect(link.argsOf('loginStart')).toEqual([['w1', { method: 'console' }]])
    expect(get().login).toMatchObject({ phase: 'code', url: 'https://claude.ai/login' })
  })

  it('sends the e-mail with the SSO method', async () => {
    const link = installFakeLink({ loginStart: () => ({ loginId: 'l1', url: 'https://sso.example/start' }) })
    openLogin(scope)
    setLoginMethod('sso')
    setLoginEmail('  me@corp.com ')
    await startLogin()
    expect(link.argsOf('loginStart')).toEqual([['w1', { method: 'sso', email: 'me@corp.com' }]])
  })

  it('shows the failure on the sheet, goes back to the choice and tells nobody else', async () => {
    installFakeLink({
      loginStart: () => {
        throw new RpcError({ code: 'user', message: 'The CLI is missing' })
      }
    })
    openLogin(scope)
    await startLogin()
    expect(get().login).toMatchObject({ phase: 'choose', error: 'The CLI is missing' })
    expect(get().toasts).toEqual([])
  })

  it('confirms the account when the computer had nothing to open (already signed in)', async () => {
    const link = installFakeLink({
      loginStart: () => ({ loginId: 'l1', url: null }),
      authStatus: () => ({ loggedIn: true, email: 'me@corp.com' })
    })
    openLogin(scope)
    await startLogin()
    expect(link.argsOf('authStatus')).toEqual([['w1']])
    expect(get().login).toMatchObject({ phase: 'done', account: 'me@corp.com' })
    expect(get().toasts[0]?.text).toContain('me@corp.com')
  })

  it('says the computer is not signed in when there was no page and no account', async () => {
    installFakeLink({ loginStart: () => ({ loginId: 'l1', url: null }), authStatus: () => ({ loggedIn: false }) })
    openLogin(scope)
    await startLogin()
    expect(get().login).toMatchObject({ phase: 'choose', error: expect.stringContaining('ainda não') })
  })

  it('hands the code to the CLI, then reads the account back', async () => {
    const link = installFakeLink({
      loginStart: () => ({ loginId: 'l1', url: 'https://claude.ai/login' }),
      loginSubmitCode: () => undefined,
      authStatus: () => ({ loggedIn: true, email: 'me@corp.com' })
    })
    openLogin(scope)
    await startLogin()
    await submitLoginCode('  abc#123 ')
    expect(link.argsOf('loginSubmitCode')).toEqual([['w1', 'l1', 'abc#123']])
    expect(get().login).toMatchObject({ phase: 'done', account: 'me@corp.com' })
  })

  it('keeps the code step open with the reason when the CLI rejects the code', async () => {
    installFakeLink({
      loginStart: () => ({ loginId: 'l1', url: 'https://claude.ai/login' }),
      loginSubmitCode: () => {
        throw new RpcError({ code: 'user', message: 'Invalid code' })
      }
    })
    openLogin(scope)
    await startLogin()
    await submitLoginCode('nope')
    expect(get().login).toMatchObject({ phase: 'code', error: 'Invalid code' })
  })

  it('does not submit an empty code or outside the code step', async () => {
    const link = installFakeLink({ loginSubmitCode: () => undefined })
    openLogin(scope)
    await submitLoginCode('abc')
    set((s) => (s.login ? { login: { ...s.login, phase: 'code' } } : s))
    await submitLoginCode('   ')
    expect(link.argsOf('loginSubmitCode')).toHaveLength(0)
  })

  it('cancels the sign-in on the computer when the sheet closes midway, and only then', async () => {
    const link = installFakeLink({
      loginStart: () => ({ loginId: 'l1', url: 'https://claude.ai/login' }),
      loginCancel: () => undefined
    })
    openLogin(scope)
    closeLogin()
    await settle()
    expect(link.argsOf('loginCancel')).toHaveLength(0)
    openLogin(scope)
    await startLogin()
    closeLogin()
    await settle()
    expect(get().login).toBeNull()
    expect(link.argsOf('loginCancel')).toEqual([['w1', 'l1']])
  })

  it('cancels with the id that comes back when the sheet was closed while the computer was starting', async () => {
    let release: (value: { loginId: string; url: string }) => void = () => undefined
    const link = installFakeLink({
      loginStart: () => new Promise((resolve) => (release = resolve)),
      loginCancel: () => undefined
    })
    openLogin(scope)
    const starting = startLogin()
    await settle()
    closeLogin()
    // The id is not known yet: nothing to cancel until the computer answers.
    expect(link.argsOf('loginCancel')).toHaveLength(0)
    release({ loginId: 'late', url: 'https://late.example' })
    await starting
    await settle()
    expect(link.argsOf('loginCancel')).toEqual([['w1', 'late']])
    expect(get().login).toBeNull()
  })

  it('keeps the answer of a cancelled attempt away from the next one', async () => {
    const releases: Array<(value: { loginId: string; url: string }) => void> = []
    const link = installFakeLink({
      loginStart: () => new Promise((resolve) => releases.push(resolve)),
      loginCancel: () => undefined
    })
    openLogin(scope)
    const first = startLogin()
    await settle()
    closeLogin()
    openLogin(scope)
    const second = startLogin()
    await settle()
    releases[0]?.({ loginId: 'old', url: 'https://old.example' })
    await first
    expect(get().login).toMatchObject({ phase: 'starting', loginId: null, url: null })
    expect(link.argsOf('loginCancel')).toEqual([['w1', 'old']])
    releases[1]?.({ loginId: 'new', url: 'https://new.example' })
    await second
    expect(get().login).toMatchObject({ phase: 'code', loginId: 'new', url: 'https://new.example' })
  })

  it('does not show the "no sign-in running" failure of a start the person cancelled', async () => {
    const rejects: Array<(err: unknown) => void> = []
    installFakeLink({
      loginStart: () => new Promise((_resolve, reject) => rejects.push(reject)),
      loginCancel: () => undefined
    })
    openLogin(scope)
    const first = startLogin()
    await settle()
    closeLogin()
    openLogin(scope)
    rejects[0]?.(new RpcError({ code: 'user', message: 'No sign-in is running' }))
    await first
    expect(get().login).toMatchObject({ phase: 'choose', error: null })
    expect(get().toasts).toEqual([])
  })

  it('shows the failure of a code for a sign-in another device ended', async () => {
    installFakeLink({
      loginStart: () => ({ loginId: 'l1', url: 'https://claude.ai/login' }),
      loginSubmitCode: () => {
        throw new RpcError({ code: 'user', message: 'No sign-in is running' })
      }
    })
    openLogin(scope)
    await startLogin()
    await submitLoginCode('abc')
    expect(get().login).toMatchObject({ phase: 'code', loginId: 'l1', error: 'No sign-in is running' })
  })

  it('keeps the id of the running sign-in and names it in the code', async () => {
    const link = installFakeLink({
      loginStart: () => ({ loginId: 'l7', url: 'https://claude.ai/login' }),
      loginSubmitCode: () => undefined,
      authStatus: () => ({ loggedIn: true })
    })
    openLogin(scope)
    await startLogin()
    expect(get().login).toMatchObject({ loginId: 'l7' })
    await submitLoginCode('abc')
    expect(link.argsOf('loginSubmitCode')).toEqual([['w1', 'l7', 'abc']])
    expect(get().login).toMatchObject({ phase: 'done', account: null })
  })
})

describe('sign out', () => {
  it('asks first, then signs out on the computer and says so', async () => {
    const link = installFakeLink({ logout: () => undefined })
    askLogout(scope)
    expect(get().logoutAsk).toEqual(scope)
    dismissLogout()
    expect(get().logoutAsk).toBeNull()
    await logout(scope)
    expect(link.argsOf('logout')).toEqual([['w1']])
    expect(get().toasts[0]?.text).toBe('Você saiu da conta do Claude.')
  })

  it('shows the failure', async () => {
    installFakeLink({
      logout: () => {
        throw new RpcError({ code: 'user', message: 'Could not sign out' })
      }
    })
    await logout(scope)
    expect(get().toasts[0]).toMatchObject({ tone: 'error', text: 'Could not sign out' })
  })
})
