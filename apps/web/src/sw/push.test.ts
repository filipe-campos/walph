import { describe, expect, it } from 'vitest'
import { notificationOptions, notificationUrl, parsePushPayload, pickClientToFocus, type WindowInfo } from './push'

const ORIGIN = 'https://relay.example.com'
const PAGE = '/d/d1/w/w1/c/c1'

const win = (path: string, state: Partial<WindowInfo> = {}): WindowInfo => ({
  url: `${ORIGIN}${path}`,
  focused: false,
  visible: false,
  ...state
})

describe('parsePushPayload', () => {
  it('reads a payload and ignores what else it carries', () => {
    const payload = { tag: 'd:w:c', title: 'Done', body: 'Finished', url: PAGE }
    expect(parsePushPayload(payload)).toEqual(payload)
    expect(parsePushPayload({ ...payload, extra: 1 })).toEqual(payload)
  })

  it.each([
    ['not an object', 'text'],
    ['null', null],
    ['a dismiss', { kind: 'dismiss', tag: 'd:w:c' }],
    ['no tag', { title: 'a', body: 'b', url: PAGE }],
    ['empty tag', { tag: '', title: 'a', body: 'b', url: PAGE }],
    ['non string title', { tag: 't', title: 1, body: 'b', url: PAGE }],
    ['non string body', { tag: 't', title: 'a', body: null, url: PAGE }],
    ['no url', { tag: 't', title: 'a', body: 'b' }],
    ['relative url', { tag: 't', title: 'a', body: 'b', url: 'd/1' }],
    ['absolute url', { tag: 't', title: 'a', body: 'b', url: 'https://evil.test/' }],
    ['protocol relative url', { tag: 't', title: 'a', body: 'b', url: '//evil.test/' }],
    ['backslash url', { tag: 't', title: 'a', body: 'b', url: '/\\evil.test/' }]
  ])('rejects %s', (_name, data) => {
    expect(parsePushPayload(data)).toBeNull()
  })
})

describe('notificationOptions', () => {
  it('renotifies under the tag and carries the page to open', () => {
    expect(notificationOptions({ tag: 'a:b', title: 'T', body: 'B', url: PAGE })).toEqual({
      body: 'B',
      tag: 'a:b',
      data: { url: PAGE },
      renotify: true,
      icon: '/icon-192.png',
      badge: '/icon-192.png'
    })
  })
})

describe('notificationUrl', () => {
  it('reads the url of the data and falls back to the home page', () => {
    expect(notificationUrl({ url: PAGE })).toBe(PAGE)
    expect(notificationUrl({ url: '//evil.test' })).toBe('/')
    expect(notificationUrl({})).toBe('/')
    expect(notificationUrl(null)).toBe('/')
    expect(notificationUrl(undefined)).toBe('/')
  })
})

describe('pickClientToFocus', () => {
  it('prefers a window already on the page', () => {
    const onPage = win(PAGE)
    expect(pickClientToFocus(PAGE, [win('/', { focused: true }), onPage])).toBe(onPage)
  })

  it('then the one the user is looking at, then any, then none', () => {
    const idle = win('/settings')
    const seen = win('/', { visible: true })
    expect(pickClientToFocus(PAGE, [idle, seen])).toBe(seen)
    expect(pickClientToFocus(PAGE, [idle])).toBe(idle)
    expect(pickClientToFocus(PAGE, [])).toBeNull()
  })
})
