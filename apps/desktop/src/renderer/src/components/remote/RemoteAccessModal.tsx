import { useState } from 'react'
import QRCode from 'qrcode'
import type { PairingResponse, RemoteDevice } from '@shared/remote/http'
import type { RemoteStatus } from '@shared/types'
import { Modal } from '@ui/components/Modal'
import { Button } from '@ui/components/Button'
import { Switch } from '@ui/components/Switch'
import { useNow } from '@ui/components/useNow'
import { useAsync } from '@ui/components/useAsync'
import { errorMessage } from '@ui/lib/errors'
import { useStore } from '../../store'
import { useT } from '../../i18n'
import { closeRemoteAccess } from '../../overlayActions'
import { setSettingValue } from '../../settingsActions'
import { confirmDialog } from '../../saveActions'
import { relativeSentence } from '@ui/lib/relativeTime'
import { createPairing, forgetRemote, loadRemoteDevices, registerRemote, revokeRemoteDevice } from '../../remoteActions'

/** Remote Access (`remote.manage`): relay settings, registration, pairing a device and the paired devices. */
export function RemoteAccessModal() {
  const t = useT()
  const m = t.remote.ui
  const status = useStore((s) => s.remoteStatus)
  const registered = status?.state === 'connected' || status?.state === 'connecting'

  return (
    <Modal
      title={m.title}
      className="remote-modal"
      testId="remote-access-modal"
      onClose={closeRemoteAccess}
      footer={
        <>
          {(registered || status?.state === 'error') && (
            <Button
              type="button"
              variant="ghost"
              data-testid="remote-forget"
              onClick={() => void forget(m.forgetConfirm, m.forget)}
            >
              {m.forget}
            </Button>
          )}
          <Button type="button" onClick={closeRemoteAccess}>
            {t.common.close}
          </Button>
        </>
      }
    >
      <div className="remote-body" tabIndex={-1} data-autofocus="">
        <p className="remote-intro muted">{m.intro}</p>
        {status && <Overview status={status} />}
        {status?.state === 'unregistered' && <RegisterForm secureStorage={status.secureStorage} />}
        {status?.state === 'error' && (
          <p className="remote-error" role="alert" data-testid="remote-error">
            {status.error}
          </p>
        )}
        {registered && <Pairing />}
        {registered && <Devices />}
      </div>
    </Modal>
  )
}

async function forget(question: string, confirmLabel: string): Promise<void> {
  if (await confirmDialog({ message: question, confirmLabel, destructive: true })) await forgetRemote()
}

function Overview({ status }: { status: RemoteStatus }) {
  const t = useT()
  const m = t.remote.ui
  return (
    <section className="remote-section">
      <div className="remote-row">
        <Switch
          checked={status.state !== 'off'}
          label={m.enable}
          testId="remote-enabled"
          onChange={(next) => void setSettingValue('user', 'remote.enabled', next)}
        />
        <span className={`remote-state remote-state-${status.state}`} data-testid="remote-state">
          {m.state[status.state]}
        </span>
      </div>
      {/* Keyed by the saved value: a change made in Settings replaces the draft instead of being overwritten by it. */}
      <ServerUrlField key={status.serverUrl} saved={status.serverUrl} />
      <div className="remote-field">
        <span className="muted">{m.computer}</span>
        <span data-testid="remote-desktop-name">{status.desktopName}</span>
      </div>
    </section>
  )
}

function ServerUrlField({ saved }: { saved: string }) {
  const t = useT()
  const [draft, setDraft] = useState(saved)
  const save = (): void => {
    const next = draft.trim()
    if (next !== saved) void setSettingValue('user', 'remote.serverUrl', next)
  }
  return (
    <label className="remote-field">
      <span className="muted">{t.remote.ui.server}</span>
      <input
        className="remote-input"
        data-testid="remote-server-url"
        value={draft}
        placeholder={t.settings.placeholders.remoteServerUrl}
        spellCheck={false}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === 'Enter') save()
        }}
      />
    </label>
  )
}

function RegisterForm({ secureStorage }: { secureStorage: boolean }) {
  const t = useT()
  const m = t.remote.ui
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (): Promise<void> => {
    if (!token.trim()) return
    setBusy(true)
    if (await registerRemote(token.trim())) setToken('')
    setBusy(false)
  }
  return (
    <section className="remote-section">
      <h3 className="remote-title">{m.registerTitle}</h3>
      {secureStorage ? (
        <p className="muted">{m.registerHint}</p>
      ) : (
        <p className="remote-error" role="alert">
          {t.remote.access.noKeychain}
        </p>
      )}
      <form
        className="remote-register"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <input
          className="remote-input"
          type="password"
          autoComplete="off"
          aria-label={m.tokenLabel}
          placeholder={m.tokenLabel}
          data-testid="remote-token"
          value={token}
          disabled={!secureStorage}
          onChange={(e) => setToken(e.target.value)}
        />
        <Button type="submit" variant="primary" busy={busy} disabled={!secureStorage || !token.trim()}>
          {m.register}
        </Button>
      </form>
    </section>
  )
}

const remaining = (ms: number): string => {
  const total = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

function Pairing() {
  const t = useT()
  const m = t.remote.ui
  const [pairing, setPairing] = useState<PairingResponse | null>(null)
  const [busy, setBusy] = useState(false)
  const now = useNow(1000, pairing !== null, pairing?.expiresAt)
  const url = pairing?.url ?? null
  // Scanners need dark modules on a light background, whatever the theme.
  const qr = useAsync(() => (url ? QRCode.toDataURL(url, { margin: 1, width: 200 }) : Promise.resolve(null)), [url])

  const generate = async (): Promise<void> => {
    setBusy(true)
    setPairing(await createPairing())
    setBusy(false)
  }
  const left = pairing ? pairing.expiresAt - now : 0
  const image = qr.status === 'success' ? qr.value : null
  return (
    <section className="remote-section">
      <h3 className="remote-title">{m.pairTitle}</h3>
      <p className="muted">{m.pairHint}</p>
      {pairing && left > 0 && (
        <div className="remote-pairing" data-testid="remote-pairing">
          {image && <img className="remote-qr" src={image} alt={m.qrAlt} width={200} height={200} />}
          <div className="remote-code-block">
            <span className="muted">{m.codeLabel}</span>
            <code className="remote-code" data-testid="remote-code">
              {pairing.code}
            </code>
            <span className="muted">{m.expiresIn(remaining(left))}</span>
            <code className="remote-url">{pairing.url}</code>
          </div>
        </div>
      )}
      {pairing && left <= 0 && <p className="muted">{m.expired}</p>}
      <Button
        type="button"
        variant={pairing ? 'secondary' : 'primary'}
        busy={busy}
        data-testid="remote-pair"
        onClick={() => void generate()}
      >
        {pairing ? m.newCode : m.pair}
      </Button>
    </section>
  )
}

function Devices() {
  const t = useT()
  const m = t.remote.ui
  const { status, value, error, reload } = useAsync(() => loadRemoteDevices(), [])
  const [devices, setDevices] = useState<RemoteDevice[] | null>(null)
  const list = devices ?? value ?? []
  const revoke = async (device: RemoteDevice): Promise<void> => {
    if (!(await confirmDialog({ message: m.revokeConfirm(device.name), confirmLabel: m.revoke, destructive: true })))
      return
    const next = await revokeRemoteDevice(device.id)
    if (next) setDevices(next)
  }
  return (
    <section className="remote-section">
      <div className="remote-row">
        <h3 className="remote-title">{m.devicesTitle}</h3>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          busy={status === 'loading'}
          onClick={() => {
            setDevices(null)
            reload()
          }}
        >
          <i className="codicon codicon-refresh" aria-hidden /> {t.common.refresh}
        </Button>
      </div>
      {status === 'error' && <p className="remote-error">{errorMessage(error)}</p>}
      {status === 'success' && list.length === 0 && <p className="muted">{m.noDevices}</p>}
      <ul className="remote-devices" data-testid="remote-devices">
        {list.map((device) => (
          <li key={device.id} className="remote-device">
            <span className={`remote-dot${device.online ? ' remote-dot-online' : ''}`} aria-hidden />
            <span className="remote-device-name">{device.name}</span>
            <span className="muted remote-device-meta">
              {device.online
                ? m.online
                : device.lastSeenAt
                  ? relativeSentence(device.lastSeenAt, { relative: m.lastSeen, onDate: m.lastSeenOn })
                  : m.neverSeen}
              {device.push && ` · ${m.pushOn}`}
            </span>
            <Button type="button" variant="ghost" size="sm" onClick={() => void revoke(device)}>
              {m.revoke}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  )
}
