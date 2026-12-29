import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RemoteDevice } from '@shared/remote/http'
import * as connection from './connectionActions'
import * as http from './remote/http'
import { pairBrowser, revokeOtherDevice, signOut } from './authActions'
import { get, set } from './store'
import { resetStore, settle, stubMatchMedia } from './test/helpers'

const device: RemoteDevice = {
  id: 'dev',
  name: 'iPhone · Safari',
  createdAt: 1,
  lastSeenAt: null,
  online: true,
  push: false
}

beforeEach(() => {
  resetStore()
  stubMatchMedia()
  set({ boot: 'unpaired' })
  vi.spyOn(connection, 'startConnection').mockImplementation(() => undefined)
  vi.spyOn(connection, 'stopConnection').mockImplementation(() => undefined)
})
afterEach(resetStore)

describe('pairBrowser', () => {
  it('refuses a code that cannot be one without asking the relay', async () => {
    const redeem = vi.spyOn(http, 'redeemPairing')
    expect(await pairBrowser('ABC', 'Phone')).toBe('O código precisa ter 8 caracteres (letras e números).')
    expect(redeem).not.toHaveBeenCalled()
  })

  it('normalizes the typed code and pairs', async () => {
    const redeem = vi.spyOn(http, 'redeemPairing').mockResolvedValue({ deviceId: 'dev' })
    vi.spyOn(http, 'currentDevice').mockResolvedValue(device)
    expect(await pairBrowser('abcd efgh', '  Phone  ')).toBeNull()
    expect(redeem).toHaveBeenCalledWith('ABCDEFGH', 'Phone')
    expect(get()).toMatchObject({ boot: 'ready', device })
    expect(get().route).toEqual({ name: 'home' })
    expect(connection.startConnection).toHaveBeenCalled()
  })

  it('words a code the relay refused, a throttled client and an unreachable relay', async () => {
    const redeem = vi.spyOn(http, 'redeemPairing')
    redeem.mockRejectedValueOnce(new http.HttpError(400))
    expect(await pairBrowser('ABCD-EFGH', 'Phone')).toContain('inválido, expirado ou já usado')
    redeem.mockRejectedValueOnce(new http.HttpError(429))
    expect(await pairBrowser('ABCD-EFGH', 'Phone')).toContain('Muitas tentativas')
    redeem.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    expect(await pairBrowser('ABCD-EFGH', 'Phone')).toContain('Não foi possível falar com o servidor')
    redeem.mockRejectedValueOnce(new http.HttpError(500))
    expect(await pairBrowser('ABCD-EFGH', 'Phone')).toContain('erro 500')
    expect(get().boot).toBe('unpaired')
  })
})

describe('signOut and revoke', () => {
  it('forgets this browser once the relay did', async () => {
    vi.spyOn(http, 'logout').mockResolvedValue()
    await signOut()
    expect(connection.stopConnection).toHaveBeenCalledWith('unpaired')
  })

  it('stays paired when signing out fails', async () => {
    vi.spyOn(http, 'logout').mockRejectedValue(new http.HttpError(500))
    await signOut()
    expect(connection.stopConnection).not.toHaveBeenCalled()
    expect(get().toasts).toHaveLength(1)
  })

  it('revoking this very device is signing out, revoking another one is not', async () => {
    const logout = vi.spyOn(http, 'logout').mockResolvedValue()
    const revoke = vi.spyOn(http, 'revokeDevice').mockResolvedValue()
    set({ device })
    expect(await revokeOtherDevice('other')).toBe(true)
    expect(revoke).toHaveBeenCalledWith('other')
    expect(logout).not.toHaveBeenCalled()
    expect(await revokeOtherDevice('dev')).toBe(true)
    await settle()
    expect(logout).toHaveBeenCalled()
  })
})
