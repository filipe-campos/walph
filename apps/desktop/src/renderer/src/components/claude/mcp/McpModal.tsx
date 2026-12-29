import { useMemo } from 'react'
import { McpManager } from '@ui/claude/mcp/McpManager'
import { desktopMcpHost } from '../../../claudeMcpActions'
import { closeMcpModal } from '../../../overlayActions'
import { useStore } from '../../../store'
import { useConversationOverlay } from '../useConversationOverlay'

/**
 * MCP servers of the panel's active conversation (`/mcp`). Mounted by `layout/OverlayHost.tsx`; the id comes from the
 * store (`openMcpModal`).
 */
export function McpModal() {
  const id = useConversationOverlay('mcp', closeMcpModal)
  const active = useStore((s) => s.viewActive)
  const host = useMemo(() => (id ? desktopMcpHost(id) : null), [id])
  if (!host) return null
  // `key`: switching conversations starts from scratch (list, expanded rows, authentications).
  return <McpManager key={id} host={host} active={active} onClose={closeMcpModal} />
}
