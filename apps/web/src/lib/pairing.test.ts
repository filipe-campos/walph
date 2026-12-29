import { describe, expect, it } from 'vitest'
import { HttpError } from '../remote/http'
import { deviceNameFromUserAgent, pairingFailure } from './pairing'

describe('pairingFailure', () => {
  it('tells a refused code from a throttled or unreachable relay', () => {
    expect(pairingFailure(new HttpError(400))).toBe('rejected')
    expect(pairingFailure(new HttpError(429))).toBe('rateLimited')
    expect(pairingFailure(new HttpError(500))).toEqual({ status: 500 })
    expect(pairingFailure(new TypeError('Failed to fetch'))).toBe('network')
  })
})

describe('deviceNameFromUserAgent', () => {
  it.each([
    [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
      'iPhone · Safari'
    ],
    [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0 Mobile/15E148 Safari/604.1',
      'iPhone · Chrome'
    ],
    [
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36',
      'Android · Chrome'
    ],
    [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0',
      'Mac · Edge'
    ],
    ['Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0', 'Linux · Firefox'],
    ['curl/8', 'Browser']
  ])('%s', (ua, name) => {
    expect(deviceNameFromUserAgent(ua)).toBe(name)
  })
})
