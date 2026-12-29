import type { RemoteStatus } from '@shared/types'

export interface RemoteState {
  /** Remote access of this desktop as main reports it (`null` until the first answer). App-wide, not per folder. */
  remoteStatus: RemoteStatus | null
}
