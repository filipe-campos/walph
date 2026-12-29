import { useState } from 'react'
import { LOCALE_NAMES, LOCALES, type LanguageSetting } from '@shared/i18n'
import type { RemoteDevice } from '@shared/remote/http'
import { Button } from '@ui/components/Button'
import { Segmented } from '@ui/components/Segmented'
import { Switch } from '@ui/components/Switch'
import { useAsync } from '@ui/components/useAsync'
import { useT } from '@ui/host'
import { revokeOtherDevice, signOut } from '../authActions'
import { relativeSentence } from '@ui/lib/relativeTime'
import type { ThemeSetting } from '../lib/preferences'
import { disableNotifications, enableNotifications } from '../pushActions'
import { setLanguage, setTheme } from '../preferencesActions'
import { listDevices } from '../remote/http'
import { useStore } from '../store'
import { ConfirmModal } from './ConfirmModal'
import { Header } from './Header'

function NotificationsRow() {
  const t = useT()
  const m = t.web.settings.notifications
  const { support, permission, subscribed, busy } = useStore((s) => s.notifications)
  const note =
    support === 'needsInstall'
      ? m.unsupportedIos
      : support === 'unsupported'
        ? m.unsupported
        : permission === 'denied'
          ? m.denied
          : m.description
  return (
    <section className="setting">
      <div className="setting-text">
        <h2 className="setting-label">{m.label}</h2>
        <p className="muted setting-note">{note}</p>
      </div>
      <Switch
        checked={subscribed}
        busy={busy}
        disabled={support !== 'supported' || permission === 'denied'}
        label={m.label}
        testId="notifications-switch"
        onChange={(on) => void (on ? enableNotifications() : disableNotifications())}
      />
    </section>
  )
}

function DeviceRow({ device, current, onRevoke }: { device: RemoteDevice; current: boolean; onRevoke: () => void }) {
  const t = useT()
  const m = t.web.settings.devices
  return (
    <li className="row row-split" data-testid="device" data-device-id={device.id}>
      <span className="row-main">
        <span className="row-title ellipsis">
          {device.name}
          {current && <span className="badge badge-neutral">{m.thisOne}</span>}
        </span>
        <span className="row-meta muted">
          {device.online ? (
            <span>{m.online}</span>
          ) : (
            <span>
              {device.lastSeenAt === null
                ? m.neverSeen
                : relativeSentence(device.lastSeenAt, { relative: m.lastSeen, onDate: m.lastSeenOn })}
            </span>
          )}
          {device.push && <span>{m.pushOn}</span>}
        </span>
      </span>
      <Button size="sm" variant="danger" data-testid="device-revoke" onClick={onRevoke}>
        {m.revoke}
      </Button>
    </li>
  )
}

function Devices() {
  const t = useT()
  const m = t.web.settings.devices
  const self = useStore((s) => s.device?.id)
  const [version, setVersion] = useState(0)
  const [revoking, setRevoking] = useState<RemoteDevice | null>(null)
  const devices = useAsync(listDevices, [version])
  return (
    <section className="section" aria-label={m.title}>
      <h2 className="section-title">{m.title}</h2>
      {devices.status === 'error' ? (
        <p className="muted card-note">{m.loadFailed}</p>
      ) : (
        <ul className="rows">
          {(devices.value ?? []).map((device) => (
            <DeviceRow
              key={device.id}
              device={device}
              current={device.id === self}
              onRevoke={() => setRevoking(device)}
            />
          ))}
        </ul>
      )}
      {revoking && (
        <ConfirmModal
          title={m.revokeTitle(revoking.name)}
          text={m.revokeText}
          action={m.revoke}
          onConfirm={() => void revokeOtherDevice(revoking.id).then((done) => done && setVersion((v) => v + 1))}
          onClose={() => setRevoking(null)}
        />
      )}
    </section>
  )
}

export function SettingsPage() {
  const t = useT()
  const m = t.web.settings
  const language = useStore((s) => s.language)
  const theme = useStore((s) => s.theme)
  const deviceName = useStore((s) => s.device?.name)
  const [signingOut, setSigningOut] = useState(false)

  return (
    <>
      <Header title={m.title} back />
      <div className="page-body">
        <section className="setting setting-stack">
          <h2 className="setting-label">{m.language.label}</h2>
          <Segmented<LanguageSetting>
            label={m.language.label}
            value={language}
            testPrefix="language"
            options={[
              { id: 'system', label: m.language.system },
              ...LOCALES.map((locale) => ({ id: locale, label: LOCALE_NAMES[locale] }))
            ]}
            onChange={setLanguage}
          />
        </section>
        <section className="setting setting-stack">
          <h2 className="setting-label">{m.theme.label}</h2>
          <Segmented<ThemeSetting>
            label={m.theme.label}
            value={theme}
            testPrefix="theme"
            options={[
              { id: 'system', label: m.theme.system },
              { id: 'dark', label: m.theme.dark },
              { id: 'light', label: m.theme.light }
            ]}
            onChange={setTheme}
          />
        </section>
        <NotificationsRow />
        <section className="setting">
          <div className="setting-text">
            <h2 className="setting-label">{m.device.label}</h2>
            <p className="muted setting-note mono" data-testid="device-name">
              {deviceName}
            </p>
          </div>
        </section>
        <Devices />
        <section className="setting">
          <div className="setting-text">
            <h2 className="setting-label">{m.signOut.label}</h2>
            <p className="muted setting-note">{m.signOut.description}</p>
          </div>
          <Button variant="danger" data-testid="sign-out" onClick={() => setSigningOut(true)}>
            {m.signOut.action}
          </Button>
        </section>
        {signingOut && (
          <ConfirmModal
            title={m.signOut.title}
            text={m.signOut.text}
            action={m.signOut.action}
            onConfirm={() => void signOut()}
            onClose={() => setSigningOut(false)}
          />
        )}
      </div>
    </>
  )
}
