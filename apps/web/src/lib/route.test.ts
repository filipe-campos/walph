import { describe, expect, it } from 'vitest'
import { HOME, parentRoute, parseRoute, routeHref, sameRoute, type Route } from './route'

describe('parseRoute', () => {
  it('reads every screen', () => {
    expect(parseRoute('/')).toEqual(HOME)
    expect(parseRoute('/settings')).toEqual({ name: 'settings' })
    expect(parseRoute('/pair', '#ABCD-EFGH')).toEqual({ name: 'pair', code: 'ABCD-EFGH' })
    expect(parseRoute('/pair')).toEqual({ name: 'pair', code: '' })
    expect(parseRoute('/d/dk/w/ws')).toEqual({ name: 'workspace', desktopId: 'dk', workspaceId: 'ws' })
    expect(parseRoute('/d/dk/w/ws/c/c1/')).toEqual({
      name: 'conversation',
      desktopId: 'dk',
      workspaceId: 'ws',
      conversationId: 'c1'
    })
  })

  it('decodes the ids', () => {
    expect(parseRoute('/d/a%2Fb/w/x%20y/c/z%3F')).toEqual({
      name: 'conversation',
      desktopId: 'a/b',
      workspaceId: 'x y',
      conversationId: 'z?'
    })
  })

  it('falls back to the home on anything it does not know', () => {
    expect(parseRoute('/nope')).toEqual(HOME)
    expect(parseRoute('/d/dk')).toEqual(HOME)
    expect(parseRoute('/d/dk/w/ws/c')).toEqual(HOME)
    expect(parseRoute('/d/dk/w/ws/x/1')).toEqual(HOME)
    expect(parseRoute('/d/%E0%A4%A/w/ws')).toEqual(HOME)
  })
})

describe('routeHref', () => {
  const routes: Route[] = [
    HOME,
    { name: 'settings' },
    { name: 'pair', code: '' },
    { name: 'workspace', desktopId: 'a/b', workspaceId: 'x y' },
    { name: 'conversation', desktopId: 'a/b', workspaceId: 'x y', conversationId: 'z?' }
  ]

  it('round trips through parseRoute', () => {
    for (const route of routes) {
      const url = new URL(routeHref(route), 'https://relay.test')
      expect(parseRoute(url.pathname, url.hash)).toEqual(route)
    }
  })

  it('puts the pairing code in the fragment', () => {
    expect(routeHref({ name: 'pair', code: 'ABCD' })).toBe('/pair#ABCD')
  })
})

describe('parentRoute and sameRoute', () => {
  it('goes up one level', () => {
    const conversation: Route = { name: 'conversation', desktopId: 'd', workspaceId: 'w', conversationId: 'c' }
    expect(parentRoute(conversation)).toEqual({ name: 'workspace', desktopId: 'd', workspaceId: 'w' })
    expect(parentRoute({ name: 'workspace', desktopId: 'd', workspaceId: 'w' })).toEqual(HOME)
    expect(parentRoute({ name: 'settings' })).toEqual(HOME)
  })

  it('compares by address', () => {
    expect(sameRoute(HOME, { name: 'home' })).toBe(true)
    expect(sameRoute(HOME, { name: 'settings' })).toBe(false)
  })
})
