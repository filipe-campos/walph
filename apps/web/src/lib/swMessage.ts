/** The service worker asks the open page to go to a url (`{ type: 'navigate', url }`) when a notification is tapped. */
export function navigateTarget(data: unknown): string | null {
  if (typeof data !== 'object' || data === null) return null
  const { type, url } = data as { type?: unknown; url?: unknown }
  return type === 'navigate' && typeof url === 'string' && url.startsWith('/') && !url.startsWith('//') ? url : null
}
