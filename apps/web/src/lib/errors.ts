import { t } from '@shared/i18n'
import type { RemoteErrorCode } from '@shared/remote/types'
import { errorMessage } from '@ui/lib/errors'
import { RpcError } from '../remote/socket'

/** The relay or desktop error code of a failed call, or `null` for any other failure. */
export const failureCode = (err: unknown): RemoteErrorCode | null => (err instanceof RpcError ? err.error.code : null)

/**
 * The text of a failure for the user. The desktop sends its own message already translated; only what the relay or
 * this app produces (no message) is worded here.
 */
export function errorText(err: unknown): string {
  const m = t().web.errors
  if (err instanceof RpcError) {
    const { code, message } = err.error
    if (code === 'desktopOffline') return m.desktopOffline
    if (code === 'timeout') return m.timeout
    return message || m.generic
  }
  return (err instanceof Error ? errorMessage(err) : '') || m.generic
}
