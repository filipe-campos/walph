// Remote access of this desktop (`api.remote`): the status shown in the status bar and the Remote Access modal,
// registration with the relay, pairing codes and paired devices. The connection itself lives in main.
import type { PairingResponse, RemoteDevice } from '@shared/remote/http'
import { attempt } from './attempt'
import { set } from './store'

const api = window.api

/** Keeps `remoteStatus` in line with main. Returns the unsubscribe. */
export function watchRemoteStatus(): () => void {
  const off = api.remote.onStatus((remoteStatus) => set({ remoteStatus }))
  void attempt(async () => set({ remoteStatus: await api.remote.status() }), { quiet: true })
  return off
}

export async function registerRemote(registrationToken: string): Promise<boolean> {
  return attempt(
    async () => {
      set({ remoteStatus: await api.remote.register(registrationToken) })
      return true
    },
    { fallback: false }
  )
}

export function createPairing(): Promise<PairingResponse | null> {
  return attempt(() => api.remote.pair(), { fallback: null })
}

export function loadRemoteDevices(): Promise<RemoteDevice[]> {
  return api.remote.devices()
}

export function revokeRemoteDevice(id: string): Promise<RemoteDevice[] | null> {
  return attempt(() => api.remote.revokeDevice(id), { fallback: null })
}

export async function forgetRemote(): Promise<void> {
  await attempt(async () => set({ remoteStatus: await api.remote.forget() }))
}
