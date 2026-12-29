import type { AnchorHTMLAttributes, MouseEvent } from 'react'
import { routeHref, type Route } from '../lib/route'
import { navigate } from '../routerActions'

/** A real link (so it can open in a new tab) that moves inside the app on a plain click. */
export function RouteLink({
  route,
  onClick,
  ...rest
}: { route: Route } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'>) {
  const go = (event: MouseEvent<HTMLAnchorElement>): void => {
    onClick?.(event)
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return
    event.preventDefault()
    navigate(route)
  }
  return <a {...rest} href={routeHref(route)} onClick={go} />
}
