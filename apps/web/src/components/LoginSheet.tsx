import { useEffect, useRef, useState } from 'react'
import { Button } from '@ui/components/Button'
import { CopyButton } from '@ui/components/CopyButton'
import { Icon } from '@ui/components/Icon'
import { Modal } from '@ui/components/Modal'
import { Segmented } from '@ui/components/Segmented'
import { useT } from '@ui/host'
import { closeLogin, setLoginEmail, setLoginMethod, startLogin, submitLoginCode } from '../accountActions'
import { openOnDevice } from '../hosts'
import { useStore, type LoginMethod, type LoginState } from '../store'

const METHODS: readonly LoginMethod[] = ['claudeai', 'console', 'sso']

function ChooseStep({ login }: { login: LoginState }) {
  const t = useT()
  const m = t.web.login
  const busy = login.phase === 'starting'
  return (
    <form
      className="login-step"
      onSubmit={(e) => {
        e.preventDefault()
        void startLogin()
      }}
    >
      <p className="login-intro">{m.intro}</p>
      <div className="field">
        <span className="field-label">{m.method}</span>
        <Segmented
          label={m.method}
          value={login.method}
          options={METHODS.map((id) => ({ id, label: m.methods[id], disabled: busy }))}
          onChange={setLoginMethod}
          testPrefix="login-method"
        />
        <p className="field-hint muted">{m.methodHints[login.method]}</p>
      </div>
      {login.method === 'sso' && (
        <label className="field">
          <span className="field-label">{m.email}</span>
          <input
            type="email"
            autoComplete="email"
            inputMode="email"
            placeholder={m.emailPlaceholder}
            value={login.email}
            disabled={busy}
            data-testid="login-email"
            onChange={(e) => setLoginEmail(e.target.value)}
          />
        </label>
      )}
      <button type="submit" hidden />
    </form>
  )
}

function CodeStep({ login, code, onCode }: { login: LoginState; code: string; onCode: (code: string) => void }) {
  const t = useT()
  const m = t.web.login
  const busy = login.phase === 'submitting'
  const url = login.url ?? ''
  const codeRef = useRef<HTMLInputElement>(null)
  // The step replaces one whose button had the focus: the field takes it (the Modal only places focus on its own mount).
  useEffect(() => codeRef.current?.focus(), [])
  return (
    <form
      className="login-step"
      onSubmit={(e) => {
        e.preventDefault()
        void submitLoginCode(code)
      }}
    >
      <p className="login-intro">{m.stepOpen}</p>
      <div className="login-actions">
        <Button variant="primary" icon="external" data-testid="login-open" onClick={() => openOnDevice(url)}>
          {m.openPage}
        </Button>
        <CopyButton text={url} label={m.copyLink} />
      </div>
      <p className="login-intro">{m.stepPaste}</p>
      <label className="field">
        <span className="field-label">{m.codeLabel}</span>
        <input
          ref={codeRef}
          autoComplete="one-time-code"
          autoCapitalize="off"
          spellCheck={false}
          placeholder={m.codePlaceholder}
          value={code}
          // Not `disabled`: that would drop the focus while the code is being checked.
          readOnly={busy}
          data-testid="login-code"
          onChange={(e) => onCode(e.target.value)}
        />
      </label>
      <button type="submit" hidden />
    </form>
  )
}

function LoginModal({ login }: { login: LoginState }) {
  const t = useT()
  const m = t.web.login
  const [code, setCode] = useState('')
  const choosing = login.phase === 'choose' || login.phase === 'starting'
  const coding = login.phase === 'code' || login.phase === 'submitting'
  const done = login.phase === 'done'
  const busy = login.phase === 'starting' || login.phase === 'submitting'
  const closeRef = useRef<HTMLButtonElement>(null)
  // The button that was pressed to get here is gone: the only way on is "Close".
  useEffect(() => {
    if (done) closeRef.current?.focus()
  }, [done])
  return (
    <Modal
      title={done ? m.doneTitle : m.title}
      testId="login-sheet"
      onClose={closeLogin}
      footer={
        done ? (
          <Button ref={closeRef} variant="primary" data-testid="login-close" onClick={closeLogin}>
            {t.common.close}
          </Button>
        ) : (
          <>
            <Button data-testid="login-cancel" onClick={closeLogin}>
              {t.common.cancel}
            </Button>
            {choosing && (
              <Button variant="primary" busy={busy} data-testid="login-start" onClick={() => void startLogin()}>
                {busy ? m.starting : m.start}
              </Button>
            )}
            {coding && (
              <Button
                variant="primary"
                busy={busy}
                disabled={!code.trim()}
                data-testid="login-submit"
                onClick={() => void submitLoginCode(code)}
              >
                {busy ? m.submitting : m.submit}
              </Button>
            )}
          </>
        )
      }
    >
      <div className="login-body" data-phase={login.phase} aria-busy={busy}>
        {done && (
          <p className="login-done" role="status" data-testid="login-done">
            <Icon name="check" />{' '}
            {login.account ? t.claude.actions.login.connectedAs(login.account) : t.claude.actions.login.connected}
          </p>
        )}
        {choosing && <ChooseStep login={login} />}
        {coding && <CodeStep login={login} code={code} onCode={setCode} />}
        {login.error && (
          <p className="login-error" role="alert" data-testid="login-error">
            {login.error}
          </p>
        )}
      </div>
    </Modal>
  )
}

/** Signing in to Claude from the phone: the computer runs the CLI; this device opens the page and returns its code. */
export function LoginSheet() {
  const login = useStore((s) => s.login)
  return login ? <LoginModal login={login} /> : null
}
