import { useEffect, useMemo } from 'react'
import { McpManager } from '@ui/claude/mcp/McpManager'
import { openOnDevice } from '../hosts'
import { closeMcp, mcpHost } from '../mcpActions'
import { conversationKey, useStore } from '../store'

/** The MCP servers of the conversation (`/mcp`): the same manager as the desktop, over the relay. */
export function McpSheet() {
  const mcp = useStore((s) => s.mcp)
  const visible = useStore((s) => s.visible)
  const key = mcp ? conversationKey(mcp.scope.desktopId, mcp.scope.workspaceId, mcp.conversationId) : null
  const exists = useStore((s) => key !== null && s.conversations[key]?.conversation != null)
  const host = useMemo(() => (mcp ? mcpHost(mcp.scope, mcp.conversationId, openOnDevice) : null), [mcp])

  // A session that closed or went away takes its manager with it.
  useEffect(() => {
    if (mcp && !exists) closeMcp()
  }, [mcp, exists])

  if (!host || !key || !exists) return null
  return <McpManager key={key} host={host} active={visible} onClose={closeMcp} />
}
