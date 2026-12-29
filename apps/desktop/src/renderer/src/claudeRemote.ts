// Requests from a remote device to this panel (`claude:remoteRequest`): open or resume a session tab, or close one.
// Always answered with `remoteDone`, so main never waits forever.
import { t } from '@shared/i18n'
import { samePath } from '@shared/pathCompare'
import type { ClaudeRemoteRequest } from '@shared/types'
import { errorMessage } from '@ui/lib/errors'
import { get } from './store'
import { bridge, findConversation } from './claudeState'
import { closeConversation, openForRemote } from './claudeLifecycle'

async function run(request: ClaudeRemoteRequest): Promise<string> {
  const { root } = get()
  if (!root || !samePath(root, request.root)) throw new Error(t().remote.host.workspaceGone)
  if (request.kind === 'open') return openForRemote(request.options)
  if (!findConversation(request.id)) throw new Error(t().remote.host.conversationGone)
  await closeConversation(request.id, { report: false })
  return request.id
}

export function handleRemoteRequest(request: ClaudeRemoteRequest): void {
  void run(request).then(
    (id) => bridge.remoteDone({ requestId: request.requestId, id }),
    (err: unknown) => bridge.remoteDone({ requestId: request.requestId, id: null, error: errorMessage(err) })
  )
}
