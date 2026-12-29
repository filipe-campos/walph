import { describe, expect, it } from 'vitest'
import { normalizePairingCode } from '@shared/remote/http'
import { PAIRING_TTL_MS, PairingCodes } from './pairing'

describe('PairingCodes', () => {
  it('issues normalized codes that redeem once into their desktop', () => {
    const codes = new PairingCodes(() => 0)
    const { code, expiresAt } = codes.create('desktop')
    expect(normalizePairingCode(code)).toBe(code)
    expect(expiresAt).toBe(PAIRING_TTL_MS)
    expect(codes.redeem(code)).toBe('desktop')
    expect(codes.redeem(code)).toBeNull()
  })

  it('expires codes', () => {
    let now = 0
    const codes = new PairingCodes(() => now)
    const { code } = codes.create('desktop')
    now = PAIRING_TTL_MS - 1
    const { code: other } = codes.create('other')
    now = PAIRING_TTL_MS
    expect(codes.redeem(code)).toBeNull()
    expect(codes.redeem(other)).toBe('other')
  })

  it('keeps one live code per desktop and drops them with the desktop', () => {
    const codes = new PairingCodes(() => 0)
    const first = codes.create('a').code
    const second = codes.create('a').code
    const third = codes.create('b').code
    codes.dropDesktop('b')
    expect(codes.redeem(first)).toBeNull()
    expect(codes.redeem(third)).toBeNull()
    expect(codes.redeem(second)).toBe('a')
  })
})
