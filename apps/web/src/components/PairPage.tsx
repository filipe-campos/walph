import { useEffect, useState, type SyntheticEvent } from 'react'
import { useT } from '@ui/host'
import { Button } from '@ui/components/Button'
import { Logo } from '@ui/components/Logo'
import { pairBrowser } from '../authActions'
import { deviceNameFromUserAgent } from '../lib/pairing'
import { useStore } from '../store'

export function PairPage() {
  const t = useT()
  const m = t.web.pair
  const initialCode = useStore((s) => (s.route.name === 'pair' ? s.route.code : ''))
  const [code, setCode] = useState(initialCode)
  const [device, setDevice] = useState(() => deviceNameFromUserAgent(navigator.userAgent))
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // The code is in the field now: it should not stay in the address bar or the history.
  useEffect(() => {
    if (location.hash) history.replaceState(history.state, '', location.pathname)
  }, [])

  const submit = (event: SyntheticEvent): void => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    void pairBrowser(code, device).then((failure) => {
      setBusy(false)
      setError(failure)
    })
  }

  return (
    <main className="pair">
      <form className="pair-card" onSubmit={submit}>
        <Logo variant="full" size={30} />
        <h1 className="pair-title" data-testid="page-title">
          {m.title}
        </h1>
        <p className="muted">{m.intro}</p>
        <label className="field">
          <span className="field-label">{m.codeLabel}</span>
          <input
            className="pair-code"
            data-testid="pair-code"
            value={code}
            maxLength={16}
            autoCapitalize="characters"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            inputMode="text"
            aria-invalid={error !== null || undefined}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
          />
        </label>
        <p className="field-hint muted">{m.codeHint}</p>
        <label className="field">
          <span className="field-label">{m.deviceLabel}</span>
          <input
            data-testid="pair-device"
            value={device}
            maxLength={60}
            autoComplete="off"
            onChange={(e) => setDevice(e.target.value)}
          />
        </label>
        {error && (
          <p className="form-error" role="alert" data-testid="pair-error">
            {error}
          </p>
        )}
        <Button type="submit" variant="primary" busy={busy} data-testid="pair-submit">
          {busy ? m.submitting : m.submit}
        </Button>
      </form>
    </main>
  )
}
