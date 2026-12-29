import type { RelayConfig } from './config'
import type { Hub } from './hub'
import type { PairingCodes } from './pairing'
import type { RelayStore } from './store'

export interface RelayContext {
  config: RelayConfig
  store: RelayStore
  hub: Hub
  pairings: PairingCodes
  now: () => number
  vapidPublicKey: string
}
