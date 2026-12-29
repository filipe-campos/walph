import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const env = vi.hoisted(() => ({ dir: '', packaged: false, available: true, backend: 'gnome_libsecret' }))

vi.mock('electron', () => ({
  app: {
    getPath: () => env.dir,
    get isPackaged() {
      return env.packaged
    }
  },
  safeStorage: {
    isAsyncEncryptionAvailable: async () => env.available,
    getSelectedStorageBackend: () => env.backend,
    encryptStringAsync: async (text: string) => Buffer.from(`enc:${text}`),
    decryptStringAsync: async (data: Buffer) => ({ result: data.toString().slice(4), shouldReEncrypt: false })
  }
}))

const { canStoreCredentials, clearCredentials, loadCredentials, saveCredentials } = await import('./credentials')

const file = (): string => join(env.dir, 'remote', 'credentials.json')

beforeEach(() => {
  env.dir = mkdtempSync(join(tmpdir(), 'walph-cred-'))
  env.packaged = false
  env.available = true
  vi.stubEnv('WALPH_REMOTE_PLAIN_CREDENTIALS', '')
})
afterAll(() => vi.unstubAllEnvs())

describe('remote credentials', () => {
  it('keeps the token encrypted on disk and reads it back', async () => {
    await saveCredentials({ serverUrl: 'https://r', desktopId: 'd1', token: 'secret' })
    const saved = JSON.parse(readFileSync(file(), 'utf8'))
    expect(saved).toEqual({
      serverUrl: 'https://r',
      desktopId: 'd1',
      encrypted: Buffer.from('enc:secret').toString('base64')
    })
    await expect(loadCredentials()).resolves.toEqual({ serverUrl: 'https://r', desktopId: 'd1', token: 'secret' })
    await clearCredentials()
    await expect(loadCredentials()).resolves.toBeNull()
    rmSync(env.dir, { recursive: true, force: true })
  })

  it('without a keychain nothing can be stored or read; plain text only for unpackaged tests', async () => {
    env.available = false
    await expect(canStoreCredentials()).resolves.toBe(false)
    vi.stubEnv('WALPH_REMOTE_PLAIN_CREDENTIALS', '1')
    await expect(canStoreCredentials()).resolves.toBe(true)
    await saveCredentials({ serverUrl: 'https://r', desktopId: 'd1', token: 'plain' })
    await expect(loadCredentials()).resolves.toMatchObject({ token: 'plain' })
    env.packaged = true
    await expect(loadCredentials()).resolves.toBeNull()
    rmSync(env.dir, { recursive: true, force: true })
  })

  it('refuses the Linux basic_text backend', async () => {
    vi.spyOn(process, 'platform', 'get').mockReturnValue('linux')
    env.backend = 'basic_text'
    await expect(canStoreCredentials()).resolves.toBe(false)
    env.backend = 'kwallet6'
    await expect(canStoreCredentials()).resolves.toBe(true)
    rmSync(env.dir, { recursive: true, force: true })
  })
})
