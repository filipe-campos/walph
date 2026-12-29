// The screens of the app and their URLs. Pure: the History API glue is in `routerActions.ts`.

export type Route =
  | { name: 'pair'; code: string }
  | { name: 'home' }
  | { name: 'workspace'; desktopId: string; workspaceId: string }
  | { name: 'conversation'; desktopId: string; workspaceId: string; conversationId: string }
  | { name: 'settings' }

export const HOME: Route = { name: 'home' }

function decode(segment: string): string | null {
  try {
    return decodeURIComponent(segment)
  } catch {
    return null
  }
}

/** The route of a location; an unknown or malformed path is the home. */
export function parseRoute(pathname: string, hash = ''): Route {
  const parts = pathname.split('/').filter(Boolean)
  const [first, desktop, w, workspace, c, conversation] = parts.map(decode)
  if (first === 'pair' && parts.length === 1) return { name: 'pair', code: hash.replace(/^#/, '') }
  if (first === 'settings' && parts.length === 1) return { name: 'settings' }
  if (first === 'd' && desktop && w === 'w' && workspace) {
    if (parts.length === 4) return { name: 'workspace', desktopId: desktop, workspaceId: workspace }
    if (parts.length === 6 && c === 'c' && conversation)
      return { name: 'conversation', desktopId: desktop, workspaceId: workspace, conversationId: conversation }
  }
  return HOME
}

export function routeHref(route: Route): string {
  switch (route.name) {
    case 'pair':
      return route.code ? `/pair#${route.code}` : '/pair'
    case 'home':
      return '/'
    case 'settings':
      return '/settings'
    case 'workspace':
      return `/d/${encodeURIComponent(route.desktopId)}/w/${encodeURIComponent(route.workspaceId)}`
    case 'conversation':
      return `${routeHref({ ...route, name: 'workspace' })}/c/${encodeURIComponent(route.conversationId)}`
  }
}

/** Where "back" goes when there is no in-app history to return to. */
export function parentRoute(route: Route): Route {
  if (route.name === 'conversation')
    return { name: 'workspace', desktopId: route.desktopId, workspaceId: route.workspaceId }
  return HOME
}

export function sameRoute(a: Route, b: Route): boolean {
  return routeHref(a) === routeHref(b)
}
