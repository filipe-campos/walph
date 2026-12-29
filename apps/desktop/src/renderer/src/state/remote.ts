import type { RemoteState } from '../types/remote'

export function globalRemoteState(): RemoteState {
  return { remoteStatus: null }
}
