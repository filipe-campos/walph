// The MCP server manager (`/mcp`) of a conversation, answered with the desktop that owns the session.
import { t } from '@shared/i18n'
import type { McpHost } from '@ui/claude/mcp/mcpHost'
import { attempt } from './attempt'
import { errorText } from './lib/errors'
import { rpc } from './link'
import { set, type ConversationScope } from './store'

export const openMcp = (scope: ConversationScope, conversationId: string): void =>
  set({ mcp: { scope, conversationId } })

export const closeMcp = (): void => set({ mcp: null })

/**
 * What the manager asks, for one conversation. A failure tells the person (`Claude: …`) and answers `null`, except the
 * polling ones (`quiet`) and `add`, whose error the form shows inline. The page the sign-in opens is opened here, on
 * the device: the computer never opens it for a remote client.
 */
export function mcpHost(scope: ConversationScope, conversationId: string, openUrl: (url: string) => void): McpHost {
  const { desktopId, workspaceId } = scope
  const call = <T>(run: () => Promise<T>, quiet = false): Promise<T | null> =>
    attempt(run, {
      fallback: null,
      quiet,
      format: (message) => t().claude.actions.failed(message)
    })
  return {
    status: (quiet) => call(() => rpc(desktopId).mcpStatus(workspaceId, conversationId), quiet),
    toggle: (name, enabled) => call(() => rpc(desktopId).mcpToggle(workspaceId, conversationId, name, enabled)),
    reconnect: (name) => call(() => rpc(desktopId).mcpReconnect(workspaceId, conversationId, name)),
    authenticate: (name) => call(() => rpc(desktopId).mcpAuthenticate(workspaceId, conversationId, name)),
    submitCallback: (name, url) => call(() => rpc(desktopId).mcpSubmitCallback(workspaceId, conversationId, name, url)),
    clearAuth: (name) => call(() => rpc(desktopId).mcpClearAuth(workspaceId, conversationId, name)),
    add: async (input) => {
      try {
        return { servers: await rpc(desktopId).mcpAdd(workspaceId, conversationId, input) }
      } catch (err) {
        return { error: errorText(err) }
      }
    },
    remove: (name, scopeOfServer) =>
      call(() => rpc(desktopId).mcpRemove(workspaceId, conversationId, name, scopeOfServer)),
    openUrl
  }
}
