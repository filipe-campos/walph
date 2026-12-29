// What a remote call sends back when it fails: a protocol code plus a translated message. Unexpected failures are
// logged here and reach the device as a generic text (their details may carry local paths).

import { t } from '@shared/i18n'
import type { RemoteError, RemoteErrorCode } from '@shared/remote/types'
import { ConversationError } from '../claude/conversationError'
import { UserError } from '../errors'
import { createLog } from '../log'

const log = createLog('remote')

/** A refusal with its protocol code (workspace gone, not allowed for a remote device...). */
export class RemoteFailure extends UserError {
  constructor(
    readonly code: RemoteErrorCode,
    message: string
  ) {
    super(message)
  }
}

export function toRemoteError(method: string, err: unknown): RemoteError {
  if (err instanceof RemoteFailure) return { code: err.code, message: err.message }
  if (err instanceof ConversationError) return { code: err.code, message: err.message }
  if (err instanceof UserError) return { code: 'user', message: err.message }
  log.error(`${method} failed:`, err)
  return { code: 'unexpected', message: t().remote.host.unexpected }
}
