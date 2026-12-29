import { resolve } from 'node:path'

export type LogLevel = 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent'

export interface VapidKeys {
  publicKey: string
  privateKey: string
}

export interface RelayConfig {
  port: number
  host: string
  /** Origin of PUBLIC_URL, without a trailing slash (`https://relay.example.com`). */
  publicUrl: string
  registrationToken: string
  dataDir: string
  webRoot: string | null
  /** `null` = generated on first boot and kept in the data folder. */
  vapidKeys: VapidKeys | null
  vapidSubject: string
  secureCookie: boolean
  trustProxy: boolean | number | string
  logLevel: LogLevel
}

const MIN_REGISTRATION_TOKEN_LENGTH = 24

const LOG_LEVELS: readonly LogLevel[] = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

const isLogLevel = (v: string): v is LogLevel => (LOG_LEVELS as readonly string[]).includes(v)

function value(env: Readonly<Record<string, string | undefined>>, key: string): string | null {
  const raw = env[key]?.trim()
  return raw ? raw : null
}

function parsePublicUrl(raw: string | null, problems: string[]): URL | null {
  if (!raw) {
    problems.push('PUBLIC_URL is required (the public https origin of the relay)')
    return null
  }
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    problems.push('PUBLIC_URL is not a valid URL')
    return null
  }
  const loopback = LOOPBACK_HOSTS.has(url.hostname) || url.hostname.endsWith('.localhost')
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) {
    problems.push('PUBLIC_URL must be https (http is only accepted for localhost)')
    return null
  }
  if (url.pathname !== '/' || url.search || url.hash || url.username || url.password) {
    problems.push('PUBLIC_URL must be an origin, without path, query or credentials')
    return null
  }
  return url
}

function parsePort(raw: string | null, problems: string[]): number {
  if (raw === null) return 8080
  const port = /^\d+$/.test(raw) ? Number(raw) : NaN
  if (!Number.isInteger(port) || port > 65535) {
    problems.push('PORT must be an integer between 0 and 65535')
    return 8080
  }
  return port
}

function parseTrustProxy(raw: string | null): boolean | number | string {
  if (raw === null || raw === 'false') return false
  if (raw === 'true') return true
  return /^\d+$/.test(raw) ? Number(raw) : raw
}

/** Reads the relay settings from an environment record; throws one error listing every problem found. */
export function parseConfig(env: Readonly<Record<string, string | undefined>>): RelayConfig {
  const problems: string[] = []
  const url = parsePublicUrl(value(env, 'PUBLIC_URL'), problems)
  const port = parsePort(value(env, 'PORT'), problems)

  const registrationToken = value(env, 'REGISTRATION_TOKEN') ?? ''
  if (registrationToken.length < MIN_REGISTRATION_TOKEN_LENGTH) {
    problems.push(`REGISTRATION_TOKEN is required, with at least ${MIN_REGISTRATION_TOKEN_LENGTH} characters`)
  }

  const publicKey = value(env, 'VAPID_PUBLIC_KEY')
  const privateKey = value(env, 'VAPID_PRIVATE_KEY')
  if ((publicKey === null) !== (privateKey === null)) {
    problems.push('VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY must be set together')
  }
  const subject = value(env, 'VAPID_SUBJECT')
  if (subject !== null && !/^(mailto:|https:\/\/)/.test(subject)) {
    problems.push('VAPID_SUBJECT must be a mailto: or https:// URL')
  }

  const logLevel = value(env, 'LOG_LEVEL') ?? 'info'
  if (!isLogLevel(logLevel)) problems.push(`LOG_LEVEL must be one of ${LOG_LEVELS.join(', ')}`)

  if (problems.length > 0 || !url || !isLogLevel(logLevel)) {
    throw new Error(`Invalid relay configuration:\n- ${problems.join('\n- ')}`)
  }

  const webRoot = value(env, 'WEB_ROOT')
  return {
    port,
    host: value(env, 'HOST') ?? '0.0.0.0',
    publicUrl: url.origin,
    registrationToken,
    dataDir: resolve(value(env, 'DATA_DIR') ?? '/data'),
    webRoot: webRoot === null ? null : resolve(webRoot),
    vapidKeys: publicKey !== null && privateKey !== null ? { publicKey, privateKey } : null,
    vapidSubject: subject ?? `mailto:walph@${url.hostname.replace(/^\[|\]$/g, '')}`,
    secureCookie: url.protocol === 'https:',
    trustProxy: parseTrustProxy(value(env, 'TRUST_PROXY')),
    logLevel
  }
}
