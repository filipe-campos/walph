/**
 * Bare slash commands the CLI cannot run in SDK mode, so the client handles them itself (`/clear` opens a new
 * conversation, `/mcp`, `/usage`, `/login` and `/logout` open a screen). Never sent to the CLI.
 */
const LOCAL_COMMANDS = ['clear', 'mcp', 'usage', 'login', 'logout'] as const

export type LocalCommand = (typeof LOCAL_COMMANDS)[number]

const isLocal = (name: string): name is LocalCommand => (LOCAL_COMMANDS as readonly string[]).includes(name)

/** The local command typed alone in the prompt (surrounding spaces allowed), or `null`. */
export function localCommandOf(text: string): LocalCommand | null {
  const trimmed = text.trim()
  if (!trimmed.startsWith('/')) return null
  const name = trimmed.slice(1)
  return isLocal(name) ? name : null
}
