// The Claude account of the computer, driven from the phone: sign in (the computer runs `claude auth login`, this
// device opens the page and hands back the code it shows) and sign out.
import { t } from '@shared/i18n'
import type { RemoteLoginOptions } from '@shared/remote/types'
import { attempt } from './attempt'
import { errorText } from './lib/errors'
import { rpc } from './link'
import { get, set, type ConversationScope, type LoginMethod, type LoginState } from './store'
import { notify } from './toasts'

function patchLogin(patch: Partial<LoginState>): void {
  set((s) => (s.login ? { login: { ...s.login, ...patch } } : s))
}

let attempts = 0

/**
 * True while the sheet still shows the attempt a call belongs to: a cancelled or replaced one (the counter moves on
 * every open and every start) ignores its late answers.
 */
const stillOn = (round: number, ...phases: LoginState['phase'][]): boolean => {
  const login = get().login
  return login !== null && login.attempt === round && phases.includes(login.phase)
}

export function openLogin(scope: ConversationScope): void {
  set({
    login: {
      scope,
      attempt: ++attempts,
      loginId: null,
      phase: 'choose',
      method: 'claudeai',
      email: '',
      url: null,
      error: null,
      account: null
    }
  })
}

export const setLoginMethod = (method: LoginMethod): void => patchLogin({ method, error: null })
export const setLoginEmail = (email: string): void => patchLogin({ email, error: null })

function optionsOf(login: LoginState): RemoteLoginOptions {
  const email = login.email.trim()
  return { method: login.method, ...(login.method === 'sso' && email && { email }) }
}

/** Signed in now? Then the sheet says as whom; otherwise it says what is missing and goes back to `fallback`. */
async function confirmSignedIn(scope: ConversationScope, mine: number, fallback: 'choose' | 'code'): Promise<void> {
  const status = await attempt(() => rpc(scope.desktopId).authStatus(scope.workspaceId), {
    onError: (err) => {
      if (stillOn(mine, 'starting', 'submitting')) patchLogin({ phase: fallback, error: errorText(err) })
    },
    quiet: true
  })
  if (!status || !stillOn(mine, 'starting', 'submitting')) return
  if (!status.loggedIn) {
    patchLogin({ phase: fallback, error: t().web.login.notSignedIn })
    return
  }
  patchLogin({ phase: 'done', error: null, account: status.email ?? null })
  notify(status.email ? t().claude.actions.login.connectedAs(status.email) : t().claude.actions.login.connected)
}

/** Ends a sign-in on the computer. A cancel for a sign-in that is no longer the running one is ignored there. */
function cancelOnComputer(scope: ConversationScope, loginId: string): void {
  void attempt(() => rpc(scope.desktopId).loginCancel(scope.workspaceId, loginId), { quiet: true })
}

/** "Continue": the computer starts `claude auth login` and answers with the page to open (`null` = nothing to open). */
export async function startLogin(): Promise<void> {
  const login = get().login
  if (login?.phase !== 'choose') return
  const { scope } = login
  const mine = ++attempts
  patchLogin({ phase: 'starting', attempt: mine, loginId: null, error: null })
  const started = await attempt(() => rpc(scope.desktopId).loginStart(scope.workspaceId, optionsOf(login)), {
    quiet: true,
    onError: (err) => {
      // A cancel makes the pending start fail with "no sign-in running": only the sheet still waiting shows it.
      if (stillOn(mine, 'starting')) patchLogin({ phase: 'choose', error: errorText(err) })
    }
  })
  if (!started) return
  if (!stillOn(mine, 'starting')) {
    // The sheet was closed (or restarted) while the computer was starting: that sign-in must not be left running.
    cancelOnComputer(scope, started.loginId)
    return
  }
  patchLogin({ loginId: started.loginId })
  if (started.url) patchLogin({ phase: 'code', url: started.url })
  else await confirmSignedIn(scope, mine, 'choose')
}

/** The code the sign-in page showed: typed into the running `claude auth login`, then the account is read back. */
export async function submitLoginCode(code: string): Promise<void> {
  const login = get().login
  const value = code.trim()
  if (login?.phase !== 'code' || !login.loginId || !value) return
  const { scope, loginId, attempt: mine } = login
  patchLogin({ phase: 'submitting', error: null })
  const accepted = await attempt(
    async () => {
      await rpc(scope.desktopId).loginSubmitCode(scope.workspaceId, loginId, value)
      return true
    },
    {
      quiet: true,
      onError: (err) => {
        if (stillOn(mine, 'submitting')) patchLogin({ phase: 'code', error: errorText(err) })
      }
    }
  )
  if (accepted && stillOn(mine, 'submitting')) await confirmSignedIn(scope, mine, 'code')
}

/** Closes the sheet; a sign-in still running on the computer is cancelled. */
export function closeLogin(): void {
  const login = get().login
  if (!login) return
  set({ login: null })
  // Still starting: the id is not known yet, `startLogin` cancels it when the answer comes.
  if (login.loginId && (login.phase === 'code' || login.phase === 'submitting'))
    cancelOnComputer(login.scope, login.loginId)
}

export const askLogout = (scope: ConversationScope): void => set({ logoutAsk: scope })
export const dismissLogout = (): void => set({ logoutAsk: null })

/** Signs out on the computer; its idle conversations restart to read the new (empty) account. */
export async function logout(scope: ConversationScope): Promise<void> {
  await attempt(async () => {
    await rpc(scope.desktopId).logout(scope.workspaceId)
    notify(t().claude.actions.logout.done)
  })
}
