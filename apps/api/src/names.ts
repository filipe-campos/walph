const MAX_NAME_LENGTH = 60

/** Text from a client made safe to store and show: no control characters, trimmed, at most `maxLength` code points. */
export const cleanText = (input: string, maxLength: number): string =>
  [...input.replace(/\p{Cc}/gu, '').trim()].slice(0, maxLength).join('').trimEnd()

export function cleanName(input: unknown, fallback: string): string {
  const name = typeof input === 'string' ? cleanText(input, MAX_NAME_LENGTH) : ''
  return name || fallback
}
