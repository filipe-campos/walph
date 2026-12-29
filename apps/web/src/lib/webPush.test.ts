import { describe, expect, it } from 'vitest'
import { conversationTag, pushSupport, subscriptionBody, urlBase64ToUint8Array } from './webPush'

describe('urlBase64ToUint8Array', () => {
  it('decodes base64url with and without padding', () => {
    expect([...urlBase64ToUint8Array('AQID')]).toEqual([1, 2, 3])
    expect([...urlBase64ToUint8Array('-_8')]).toEqual([251, 255])
  })
})

describe('pushSupport', () => {
  const base = { serviceWorker: true, pushManager: true, notification: true, userAgent: '', standalone: false }

  it('supports a browser with all three APIs', () => {
    expect(pushSupport(base)).toBe('supported')
  })

  it('asks iOS Safari tabs to install the app first', () => {
    const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'
    expect(pushSupport({ ...base, pushManager: false, userAgent: iphone })).toBe('needsInstall')
    expect(pushSupport({ ...base, pushManager: false, userAgent: iphone, standalone: true })).toBe('unsupported')
  })

  it('gives up on any other browser without them', () => {
    expect(pushSupport({ ...base, notification: false })).toBe('unsupported')
  })
})

describe('subscriptionBody', () => {
  it('needs the endpoint and both keys', () => {
    expect(subscriptionBody({ endpoint: 'https://push/x', keys: { p256dh: 'a', auth: 'b' } })).toEqual({
      endpoint: 'https://push/x',
      keys: { p256dh: 'a', auth: 'b' }
    })
    expect(subscriptionBody({ endpoint: 'https://push/x', keys: { p256dh: 'a' } })).toBeNull()
    expect(subscriptionBody({})).toBeNull()
  })
})

describe('conversationTag', () => {
  it('joins the ids the way the relay tags the notifications of a conversation', () => {
    expect(conversationTag('d1', 'w1', 'c1')).toBe('d1:w1:c1')
  })
})
