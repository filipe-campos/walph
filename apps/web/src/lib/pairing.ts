import { HttpError } from '../remote/http'

export type PairingFailure = 'rejected' | 'rateLimited' | 'network' | { status: number }

/** What the relay's answer to a redeem means to the person typing the code. */
export function pairingFailure(err: unknown): PairingFailure {
  if (!(err instanceof HttpError)) return 'network'
  if (err.status === 400) return 'rejected'
  if (err.status === 429) return 'rateLimited'
  return { status: err.status }
}

function osOf(ua: string): string {
  if (/iPhone/.test(ua)) return 'iPhone'
  if (/iPad/.test(ua)) return 'iPad'
  if (/Android/.test(ua)) return 'Android'
  if (/CrOS/.test(ua)) return 'Chromebook'
  if (/Windows/.test(ua)) return 'Windows'
  if (/Macintosh|Mac OS X/.test(ua)) return 'Mac'
  if (/Linux|X11/.test(ua)) return 'Linux'
  return ''
}

function browserOf(ua: string): string {
  if (/Edg(e|A|iOS)?\//.test(ua)) return 'Edge'
  if (/OPR\/|Opera/.test(ua)) return 'Opera'
  if (/SamsungBrowser/.test(ua)) return 'Samsung Internet'
  if (/Firefox\/|FxiOS\//.test(ua)) return 'Firefox'
  if (/Chrome\/|CriOS\//.test(ua)) return 'Chrome'
  if (/Safari\//.test(ua)) return 'Safari'
  return ''
}

/** `iPhone · Safari`: what the paired devices list shows for this browser, from its user agent. */
export function deviceNameFromUserAgent(ua: string): string {
  return [osOf(ua), browserOf(ua)].filter(Boolean).join(' · ') || 'Browser'
}
