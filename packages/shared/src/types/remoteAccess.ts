import type { PairingResponse, RemoteDevice } from '../remote/http'

/**
 * Remote access of this desktop: `off` (setting disabled), `unconfigured` (no relay URL), `unregistered` (URL set, the
 * desktop has not registered with that relay yet), then the connection itself.
 */
export type RemoteConnectionState = 'off' | 'unconfigured' | 'unregistered' | 'connecting' | 'connected' | 'error'

export interface RemoteStatus {
  state: RemoteConnectionState
  /** `remote.serverUrl` as configured. */
  serverUrl: string
  /** Name the paired devices see for this computer. */
  desktopName: string
  /** Translated reason when `state` is `error` (refused by the relay, keychain unavailable…). */
  error: string | null
  /** The OS keychain can keep the desktop token; without it registering is refused. */
  secureStorage: boolean
}

export interface RemoteAccessApi {
  status(): Promise<RemoteStatus>
  onStatus(cb: (status: RemoteStatus) => void): () => void
  /** Registers this desktop with the configured relay using the token set on the server (asked once). */
  register(registrationToken: string): Promise<RemoteStatus>
  /** A fresh pairing code (and the URL of its QR code) for a new device. */
  pair(): Promise<PairingResponse>
  devices(): Promise<RemoteDevice[]>
  /** Revokes a device; returns the remaining ones. */
  revokeDevice(id: string): Promise<RemoteDevice[]>
  /** Unregisters from the relay (best effort) and deletes the local credentials. */
  forget(): Promise<RemoteStatus>
}
