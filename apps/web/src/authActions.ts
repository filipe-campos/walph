// Pairing, signing out and revoking devices.
import { t } from '@shared/i18n'
import { normalizePairingCode } from '@shared/remote/http'
import { attempt } from './attempt'
import { startConnection, stopConnection } from './connectionActions'
import { pairingFailure } from './lib/pairing'
import { dismissNotifyPrompt, offerNotifications } from './pushActions'
import { currentDevice, logout, redeemPairing, revokeDevice } from './remote/http'
import { HOME } from './lib/route'
import { navigate } from './routerActions'
import { get, set } from './store'

/** Pairs this browser with a code from a desktop. Resolves the error to show, or `null` once paired. */
export async function pairBrowser(codeInput: string, deviceName: string): Promise<string | null> {
  const m = t().web.pair.errors
  const code = normalizePairingCode(codeInput)
  if (!code) return m.invalidCode
  try {
    await redeemPairing(code, deviceName.trim())
    const device = await currentDevice()
    if (!device) return m.network
    set({ device, boot: 'ready' })
    startConnection()
    navigate(HOME, { replace: true })
    void offerNotifications()
    return null
  } catch (err) {
    const failure = pairingFailure(err)
    if (failure === 'rejected') return m.rejected
    if (failure === 'rateLimited') return m.rateLimited
    return failure === 'network' ? m.network : m.generic(failure.status)
  }
}

/** Signs this browser out: the relay forgets the device and so does the app. */
export async function signOut(): Promise<void> {
  const done = await attempt(() => logout().then(() => true), { fallback: false })
  if (!done) return
  stopConnection('unpaired')
  dismissNotifyPrompt()
}

/** Revokes another device; revoking this one is signing out. */
export async function revokeOtherDevice(id: string): Promise<boolean> {
  if (get().device?.id === id) {
    await signOut()
    return true
  }
  return attempt(() => revokeDevice(id).then(() => true), {
    fallback: false,
    format: (message) => `${t().web.settings.devices.revokeFailed} ${message}`
  })
}
