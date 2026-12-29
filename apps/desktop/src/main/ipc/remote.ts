// Remote access from the window (`api.remote`): status, registration with the relay, pairing and devices. The service
// itself lives in `remote/service.ts`.

import { t } from '@shared/i18n'
import { isNonEmptyString } from '@shared/guards'
import { UserError } from '../errors'
import {
  forgetRemote,
  onRemoteStatus,
  pairRemote,
  registerRemote,
  remoteDevices,
  remoteStatus,
  revokeRemoteDevice
} from '../remote/service'
import { allViewContents } from '../window/workspaceViews'
import { send } from '../window/send'
import { handle } from './typed'

const MAX_TOKEN_LENGTH = 512
const MAX_ID_LENGTH = 200

export function registerRemoteHandlers(): void {
  handle('remote:getStatus', () => remoteStatus())
  handle('remote:register', (_e, token: unknown) => {
    if (!isNonEmptyString(token) || token.length > MAX_TOKEN_LENGTH) throw new UserError(t().remote.access.badToken)
    return registerRemote(token.trim())
  })
  handle('remote:pair', () => pairRemote())
  handle('remote:devices', () => remoteDevices())
  handle('remote:revokeDevice', (_e, id: unknown) => {
    if (!isNonEmptyString(id) || id.length > MAX_ID_LENGTH) throw new UserError(t().remote.host.badRequest)
    return revokeRemoteDevice(id)
  })
  handle('remote:forget', () => forgetRemote())
  onRemoteStatus((status) => {
    for (const wc of allViewContents()) send(wc, 'remote:status', status)
  })
}
