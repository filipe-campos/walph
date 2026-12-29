import { HOME, parentRoute, parseRoute, routeHref, sameRoute, type Route } from './lib/route'
import { get, set, useStore } from './store'

/** Steps from the first entry this tab opened: a deep link starts at 0 and has nothing in the app to go back to. */
function position(): number {
  const state: unknown = history.state
  const idx = typeof state === 'object' && state !== null ? (state as { idx?: unknown }).idx : undefined
  return typeof idx === 'number' ? idx : 0
}

export function navigate(route: Route, options: { replace?: boolean } = {}): void {
  const href = routeHref(route)
  const here = location.pathname + location.search + location.hash
  if (options.replace || href === here) history.replaceState({ idx: position() }, '', href)
  else history.pushState({ idx: position() + 1 }, '', href)
  set({ route })
}

/**
 * `navigate`, but only while the person is still on `from`, the screen a long call started on: after it they may have
 * gone elsewhere and must not be pulled back. `false` = they moved, nothing happened.
 */
export function navigateIfStill(from: Route, to: Route, options: { replace?: boolean } = {}): boolean {
  if (!sameRoute(get().route, from)) return false
  navigate(to, options)
  return true
}

export function goBack(): void {
  if (position() > 0) history.back()
  else navigate(parentRoute(get().route), { replace: true })
}

export function startRouter(): () => void {
  const onPop = (): void => set({ route: parseRoute(location.pathname, location.hash) })
  addEventListener('popstate', onPop)
  history.replaceState({ idx: position() }, '')
  return () => removeEventListener('popstate', onPop)
}

/** An unpaired browser only sees the pairing screen; a paired one has no use for it (unless it carries a code). */
export function startRouteGuards(): () => void {
  return useStore.subscribe(
    (s) => `${s.boot}|${s.route.name}|${s.route.name === 'pair' ? s.route.code : ''}`,
    () => {
      const { boot, route } = get()
      if (boot === 'unpaired' && route.name !== 'pair') navigate({ name: 'pair', code: '' }, { replace: true })
      else if (boot === 'ready' && route.name === 'pair' && !route.code) navigate(HOME, { replace: true })
    },
    { fireImmediately: true }
  )
}
