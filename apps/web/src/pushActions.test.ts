import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { closeNotifications, startNotificationReactions } from './pushActions'
import { conversationKey, set } from './store'
import { conversation, resetStore, settle } from './test/helpers'

const ROUTE = { name: 'conversation', desktopId: 'd1', workspaceId: 'w1', conversationId: 'c1' } as const
const getNotifications = vi.fn()
let stop: () => void

function stubWorker(): void {
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { getRegistration: () => Promise.resolve({ getNotifications }) }
  })
}

function notification(): { close: ReturnType<typeof vi.fn> } {
  return { close: vi.fn() }
}

beforeEach(() => {
  resetStore()
  getNotifications.mockReset()
  getNotifications.mockResolvedValue([])
  stubWorker()
})
afterEach(() => {
  stop?.()
  Reflect.deleteProperty(navigator, 'serviceWorker')
  resetStore()
})

describe('closeNotifications', () => {
  it('closes every notification of the tag', async () => {
    const [a, b] = [notification(), notification()]
    getNotifications.mockResolvedValue([a, b])
    await closeNotifications('d1:w1:c1')
    expect(getNotifications).toHaveBeenCalledWith({ tag: 'd1:w1:c1' })
    expect(a.close).toHaveBeenCalled()
    expect(b.close).toHaveBeenCalled()
  })

  it('does nothing without a service worker', async () => {
    Reflect.deleteProperty(navigator, 'serviceWorker')
    await expect(closeNotifications('t')).resolves.toBeUndefined()
  })

  it('does not fail when the worker cannot list them', async () => {
    getNotifications.mockRejectedValue(new Error('no'))
    await expect(closeNotifications('t')).resolves.toBeUndefined()
  })
})

describe('startNotificationReactions', () => {
  it('closes the notifications of the conversation that comes on screen', async () => {
    const shown = notification()
    getNotifications.mockResolvedValue([shown])
    stop = startNotificationReactions()
    await settle()
    expect(getNotifications).not.toHaveBeenCalled()
    set({ route: ROUTE })
    await settle()
    expect(getNotifications).toHaveBeenCalledWith({ tag: 'd1:w1:c1' })
    expect(shown.close).toHaveBeenCalledTimes(1)
  })

  it('waits for the page to be visible', async () => {
    set({ route: ROUTE, visible: false })
    stop = startNotificationReactions()
    await settle()
    expect(getNotifications).not.toHaveBeenCalled()
    set({ visible: true })
    await settle()
    expect(getNotifications).toHaveBeenCalledTimes(1)
  })

  it('closes them again when the conversation reports a new status, and not for other changes', async () => {
    const key = conversationKey('d1', 'w1', 'c1')
    set({
      route: ROUTE,
      conversations: {
        [key]: {
          status: 'ready',
          conversation: conversation('c1', { agentStatus: 'running' }),
          hasMore: false,
          loadingMore: false,
          stale: false,
          failure: null
        }
      }
    })
    stop = startNotificationReactions()
    await settle()
    expect(getNotifications).toHaveBeenCalledTimes(1)
    set({ link: 'open' })
    await settle()
    expect(getNotifications).toHaveBeenCalledTimes(1)
    set((s) => {
      const entry = s.conversations[key]
      return entry?.conversation
        ? { conversations: { [key]: { ...entry, conversation: { ...entry.conversation, agentStatus: 'done' } } } }
        : s
    })
    await settle()
    expect(getNotifications).toHaveBeenCalledTimes(2)
  })
})
