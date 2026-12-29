import { describe, expect, it } from 'vitest'
import {
  formatPairingCode,
  isRemoteServerUrl,
  normalizePairingCode,
  parsePushSubscription,
  parseServerUrl,
  relayUrl
} from './http'

describe('normalizePairingCode', () => {
  it('reads any spelling of a code and maps look-alikes to digits', () => {
    expect(normalizePairingCode('abcd-efgh')).toBe('ABCDEFGH')
    expect(normalizePairingCode(' ab cd ef gh ')).toBe('ABCDEFGH')
    expect(normalizePairingCode('0O1I-L234')).toBe('00111234')
  })

  it('rejects wrong lengths and letters outside the alphabet', () => {
    expect(normalizePairingCode('ABC')).toBeNull()
    expect(normalizePairingCode('ABCDEFGHJ')).toBeNull()
    expect(normalizePairingCode('ABCDEFGU')).toBeNull()
  })

  it('formats a code in two groups', () => {
    expect(formatPairingCode('ABCDEFGH')).toBe('ABCD-EFGH')
  })
})

describe('parsePushSubscription', () => {
  const valid = { endpoint: 'https://push.example/x', keys: { p256dh: 'p', auth: 'a' } }

  it('keeps only the endpoint and keys of a valid subscription', () => {
    expect(parsePushSubscription({ ...valid, expirationTime: null })).toEqual(valid)
  })

  it('rejects non-https endpoints and missing keys', () => {
    expect(parsePushSubscription({ ...valid, endpoint: 'http://push.example/x' })).toBeNull()
    expect(parsePushSubscription({ ...valid, endpoint: 'not a url' })).toBeNull()
    expect(parsePushSubscription({ endpoint: valid.endpoint, keys: { p256dh: 'p' } })).toBeNull()
  })
})

describe('parseServerUrl / relayUrl', () => {
  it('accepts https anywhere and http only on loopback', () => {
    expect(parseServerUrl('https://walph.example.com')?.host).toBe('walph.example.com')
    expect(parseServerUrl('http://localhost:8080')?.port).toBe('8080')
    expect(parseServerUrl('http://127.0.0.1:8080')).not.toBeNull()
    expect(parseServerUrl('http://walph.example.com')).toBeNull()
    expect(parseServerUrl('ftp://walph.example.com')).toBeNull()
    expect(parseServerUrl('https://user:pw@walph.example.com')).toBeNull()
    expect(parseServerUrl('https://walph.example.com/?x=1')).toBeNull()
    expect(parseServerUrl('nope')).toBeNull()
  })

  it('isRemoteServerUrl accepts the empty value (not configured)', () => {
    expect(isRemoteServerUrl('')).toBe(true)
    expect(isRemoteServerUrl('https://a.b')).toBe(true)
    expect(isRemoteServerUrl('http://a.b')).toBe(false)
    expect(isRemoteServerUrl(3)).toBe(false)
  })

  it('builds http and socket URLs, keeping a base path', () => {
    expect(relayUrl('https://a.b/walph/', '/ws/desktop', true)).toBe('wss://a.b/walph/ws/desktop')
    expect(relayUrl('http://localhost:8080', '/api/pairings')).toBe('http://localhost:8080/api/pairings')
    expect(relayUrl('http://localhost:8080', '/ws/desktop', true)).toBe('ws://localhost:8080/ws/desktop')
    expect(() => relayUrl('http://a.b', '/x')).toThrow()
  })
})
