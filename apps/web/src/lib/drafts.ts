// What the prompt keeps between visits: the unsent text of each conversation and the messages sent, newest last. Pure:
// `drafts.ts` reads and writes them in the browser's storage.

interface Draft {
  text: string
  /** ms since the epoch of the last edit. */
  at: number
}

export type Drafts = Readonly<Record<string, Draft>>

/** A conversation id lives as long as the desktop session does, so a draft nobody opens again must not pile up. */
export const MAX_DRAFTS = 40
export const DRAFT_TTL_MS = 14 * 24 * 60 * 60 * 1000

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The drafts from their stored JSON; anything malformed or older than the TTL is dropped. */
export function parseDrafts(raw: string | null, now: number): Drafts {
  if (!raw) return {}
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return {}
  }
  if (!isRecord(value)) return {}
  const kept: Record<string, Draft> = {}
  for (const [key, entry] of Object.entries(value)) {
    if (!isRecord(entry) || typeof entry.text !== 'string' || typeof entry.at !== 'number') continue
    if (!entry.text || now - entry.at > DRAFT_TTL_MS) continue
    kept[key] = { text: entry.text, at: entry.at }
  }
  return kept
}

/** The drafts with `key` set to `text` (empty text forgets it); past `MAX_DRAFTS` the least recently edited go. */
export function withDraft(drafts: Drafts, key: string, text: string, now: number): Drafts {
  const { [key]: _old, ...rest } = drafts
  if (!text) return rest
  const next = { ...rest, [key]: { text, at: now } }
  const keys = Object.keys(next)
  if (keys.length <= MAX_DRAFTS) return next
  const newest = keys.sort((a, b) => (next[b]?.at ?? 0) - (next[a]?.at ?? 0)).slice(0, MAX_DRAFTS)
  return Object.fromEntries(newest.map((k) => [k, next[k] as Draft]))
}

/** The sent messages from their stored JSON (strings only). */
export function parseSentHistory(raw: string | null): string[] {
  if (!raw) return []
  try {
    const value: unknown = JSON.parse(raw)
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}
