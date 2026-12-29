import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

export const newToken = (): string => randomBytes(32).toString('base64url')

export const newId = (): string => randomBytes(16).toString('base64url')

const digest = (secret: string): Buffer => createHash('sha256').update(secret, 'utf8').digest()

export const hashToken = (token: string): string => digest(token).toString('base64url')

/** Whether `token` hashes to `hash`, compared in constant time. */
export function tokenMatches(token: string, hash: string): boolean {
  const expected = Buffer.from(hash, 'base64url')
  const actual = digest(token)
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}

/** Constant-time comparison of two secrets of any length (both are hashed to the same size first). */
export const secretsEqual = (given: string, expected: string): boolean =>
  timingSafeEqual(digest(given), digest(expected))
