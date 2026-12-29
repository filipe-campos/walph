import type { ClaudeMcpAuthResult, ClaudeMcpScope, ClaudeMcpServer, ClaudeMcpServerInput } from '@shared/types'

/**
 * What the MCP manager asks of the app for ONE conversation: every call returns the new server list, or `null` when it
 * failed (the app already told the person, except `add`, whose error the form shows inline).
 */
export interface McpHost {
  /** `quiet` (polling): a failure tells nobody; the manager decides when to give up. */
  status(quiet?: boolean): Promise<ClaudeMcpServer[] | null>
  toggle(name: string, enabled: boolean): Promise<ClaudeMcpServer[] | null>
  reconnect(name: string): Promise<ClaudeMcpServer[] | null>
  authenticate(name: string): Promise<ClaudeMcpAuthResult | null>
  submitCallback(name: string, callbackUrl: string): Promise<ClaudeMcpServer[] | null>
  clearAuth(name: string): Promise<ClaudeMcpServer[] | null>
  add(input: ClaudeMcpServerInput): Promise<{ servers: ClaudeMcpServer[] } | { error: string }>
  remove(name: string, scope: ClaudeMcpScope): Promise<ClaudeMcpServer[] | null>
  /** Opens the sign-in page on this device; absent when the computer that runs the app already opened it. */
  openUrl?(url: string): void
}
