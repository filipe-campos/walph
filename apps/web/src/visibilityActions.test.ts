import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { startVisibility } from './visibilityActions'
import { watchConversation } from './conversationSync'
import { get } from './store'
import { connected, conversation, desktop, installFakeLink, resetStore, settle, type FakeLink } from './test/helpers'

let link: FakeLink
let stopVisibility: () => void
const stops: Array<() => void> = []

function setVisibility(state: 'visible' | 'hidden'): void {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state)
  document.dispatchEvent(new Event('visibilitychange'))
}

beforeEach(() => {
  resetStore()
  connected(desktop('d1'))
  link = installFakeLink({ snapshot: () => ({ conversation: conversation('c1', {}, ['a']), hasMore: false }) })
  stopVisibility = startVisibility()
  stops.push(watchConversation('d1', 'w1', 'c1'))
})
afterEach(() => {
  for (const stop of stops.splice(0)) stop()
  stopVisibility()
  vi.restoreAllMocks()
  resetStore()
})

describe('startVisibility', () => {
  it('stops following the conversations on screen when the page is hidden', async () => {
    await settle()
    link.log.length = 0
    setVisibility('hidden')
    expect(get().visible).toBe(false)
    expect(link.log).toEqual(['unsubscribe d1/w1/c1'])
  })

  it('wakes the connection, follows them again and reads them when the page is shown', async () => {
    await settle()
    setVisibility('hidden')
    link.log.length = 0
    setVisibility('visible')
    await settle()
    expect(get().visible).toBe(true)
    expect(link.reconnectNow).toHaveBeenCalled()
    expect(link.probe).toHaveBeenCalled()
    expect(link.log).toEqual(['subscribe d1/w1/c1', 'rpc snapshot'])
  })
})
