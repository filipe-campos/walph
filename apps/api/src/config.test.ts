import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseConfig } from './config'

const TOKEN = 'a'.repeat(24)
const base = { PUBLIC_URL: 'https://relay.example.com', REGISTRATION_TOKEN: TOKEN }

describe('parseConfig', () => {
  it('applies the defaults', () => {
    expect(parseConfig(base)).toEqual({
      port: 8080,
      host: '0.0.0.0',
      publicUrl: 'https://relay.example.com',
      registrationToken: TOKEN,
      dataDir: resolve('/data'),
      webRoot: null,
      vapidKeys: null,
      vapidSubject: 'mailto:walph@relay.example.com',
      secureCookie: true,
      trustProxy: false,
      logLevel: 'info'
    })
  })

  it('reads every variable', () => {
    const config = parseConfig({
      ...base,
      PUBLIC_URL: 'https://relay.example.com:8443/',
      PORT: '3000',
      HOST: '127.0.0.1',
      DATA_DIR: '/var/lib/walph',
      WEB_ROOT: '/srv/web',
      VAPID_PUBLIC_KEY: 'public',
      VAPID_PRIVATE_KEY: 'private',
      VAPID_SUBJECT: 'https://example.com/contact',
      TRUST_PROXY: '1',
      LOG_LEVEL: 'debug'
    })
    expect(config).toMatchObject({
      port: 3000,
      host: '127.0.0.1',
      publicUrl: 'https://relay.example.com:8443',
      dataDir: resolve('/var/lib/walph'),
      webRoot: resolve('/srv/web'),
      vapidKeys: { publicKey: 'public', privateKey: 'private' },
      vapidSubject: 'https://example.com/contact',
      trustProxy: 1,
      logLevel: 'debug'
    })
  })

  it('accepts plain http only for localhost, without the Secure cookie', () => {
    const config = parseConfig({ ...base, PUBLIC_URL: 'http://localhost:5173' })
    expect(config.publicUrl).toBe('http://localhost:5173')
    expect(config.secureCookie).toBe(false)
    expect(config.vapidSubject).toBe('mailto:walph@localhost')
    expect(() => parseConfig({ ...base, PUBLIC_URL: 'http://relay.example.com' })).toThrow(/must be https/)
  })

  it('rejects a PUBLIC_URL that is not a bare origin', () => {
    expect(() => parseConfig({ ...base, PUBLIC_URL: 'https://example.com/relay' })).toThrow(/origin/)
    expect(() => parseConfig({ ...base, PUBLIC_URL: 'https://example.com/?a=1' })).toThrow(/origin/)
    expect(() => parseConfig({ ...base, PUBLIC_URL: 'not a url' })).toThrow(/valid URL/)
  })

  it('lists every problem at once', () => {
    let message = ''
    try {
      parseConfig({ REGISTRATION_TOKEN: 'short', PORT: '99999', VAPID_PUBLIC_KEY: 'only-one', LOG_LEVEL: 'loud' })
    } catch (err) {
      message = (err as Error).message
    }
    expect(message).toContain('PUBLIC_URL is required')
    expect(message).toContain('REGISTRATION_TOKEN')
    expect(message).toContain('PORT')
    expect(message).toContain('VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY')
    expect(message).toContain('LOG_LEVEL')
  })

  it('trims the registration token and rejects bad VAPID subjects', () => {
    expect(parseConfig({ ...base, REGISTRATION_TOKEN: `  ${TOKEN}\n` }).registrationToken).toBe(TOKEN)
    expect(() => parseConfig({ ...base, VAPID_SUBJECT: 'admin@example.com' })).toThrow(/VAPID_SUBJECT/)
  })

  it('reads TRUST_PROXY as a flag, a hop count or a list of addresses', () => {
    expect(parseConfig({ ...base, TRUST_PROXY: 'true' }).trustProxy).toBe(true)
    expect(parseConfig({ ...base, TRUST_PROXY: 'false' }).trustProxy).toBe(false)
    expect(parseConfig({ ...base, TRUST_PROXY: '10.0.0.0/8' }).trustProxy).toBe('10.0.0.0/8')
  })
})
