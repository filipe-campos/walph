import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { goBack, navigate, navigateIfStill, startRouter, startRouteGuards } from './routerActions'
import { get, set } from './store'
import { resetStore } from './test/helpers'

let stop: Array<() => void> = []

beforeEach(() => {
  resetStore()
  stop.push(startRouter())
})
afterEach(() => {
  for (const off of stop) off()
  stop = []
  resetStore()
})

describe('navigateIfStill', () => {
  it('goes where it was told while the person is still on the screen the call started from', () => {
    navigate({ name: 'settings' })
    expect(navigateIfStill({ name: 'settings' }, { name: 'home' }, { replace: true })).toBe(true)
    expect(get().route).toEqual({ name: 'home' })
  })

  it('does nothing once the person is somewhere else', () => {
    navigate({ name: 'settings' })
    expect(navigateIfStill({ name: 'home' }, { name: 'pair', code: '' })).toBe(false)
    expect(get().route).toEqual({ name: 'settings' })
    expect(location.pathname).toBe('/settings')
  })
})

describe('navigate', () => {
  it('pushes the address and updates the route', () => {
    navigate({ name: 'settings' })
    expect(location.pathname).toBe('/settings')
    expect(get().route).toEqual({ name: 'settings' })
    expect((history.state as { idx: number }).idx).toBe(1)
  })

  it('replaces the entry when asked, or when the address is the same', () => {
    navigate({ name: 'settings' })
    navigate({ name: 'settings' })
    navigate({ name: 'home' }, { replace: true })
    expect((history.state as { idx: number }).idx).toBe(1)
    expect(location.pathname).toBe('/')
  })

  it('follows the browser back and forward buttons', async () => {
    navigate({ name: 'settings' })
    history.back()
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(get().route).toEqual({ name: 'home' })
    history.forward()
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(get().route).toEqual({ name: 'settings' })
  })
})

describe('goBack', () => {
  it('goes to the parent screen when the app was opened on a deep link', () => {
    navigate({ name: 'conversation', desktopId: 'd', workspaceId: 'w', conversationId: 'c' }, { replace: true })
    goBack()
    expect(get().route).toEqual({ name: 'workspace', desktopId: 'd', workspaceId: 'w' })
    goBack()
    expect(get().route).toEqual({ name: 'home' })
  })

  it('steps back in the history when there is one', async () => {
    navigate({ name: 'settings' })
    goBack()
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(get().route).toEqual({ name: 'home' })
  })
})

describe('route guards', () => {
  it('sends an unpaired browser to the pairing screen and a paired one away from it', () => {
    stop.push(startRouteGuards())
    set({ boot: 'unpaired' })
    expect(get().route).toEqual({ name: 'pair', code: '' })
    expect(location.pathname).toBe('/pair')
    set({ boot: 'ready' })
    expect(get().route).toEqual({ name: 'home' })
  })

  it('lets a paired browser use a pairing link with a code', () => {
    stop.push(startRouteGuards())
    set({ boot: 'ready' })
    navigate({ name: 'pair', code: 'ABCD1234' })
    expect(get().route).toEqual({ name: 'pair', code: 'ABCD1234' })
  })

  it('waits while the pairing state is unknown', () => {
    stop.push(startRouteGuards())
    navigate({ name: 'settings' })
    expect(get().route).toEqual({ name: 'settings' })
  })
})
