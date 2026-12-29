// Prompt text not sent yet (per conversation) and the messages sent (↑), kept in the browser's storage so they survive a
// reload. The drafts live in memory and are written a moment after the last keystroke (and when the page is hidden or
// closed): serializing them on every key would make typing wait for the storage.
import { pushHistory } from '@ui/claude/lib/claudePrompt'
import { parseDrafts, parseSentHistory, withDraft, type Drafts } from './lib/drafts'
import { STORAGE_KEYS } from './lib/preferences'

const WRITE_DELAY_MS = 300

let drafts: Drafts | null = null
let sent: string[] | null = null
let timer: ReturnType<typeof setTimeout> | null = null
let dirty = false

// Reading `localStorage` itself throws when the browser blocks storage, so every access goes through here.
function stored(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function store(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Blocked storage or a full quota: the text just does not survive a reload.
  }
}

function loadDrafts(): Drafts {
  drafts ??= parseDrafts(stored(STORAGE_KEYS.drafts), Date.now())
  return drafts
}

export const getDraft = (key: string): string => loadDrafts()[key]?.text ?? ''

/** Writes the drafts now, if any changed since they were last written. */
export function flushDrafts(): void {
  if (timer !== null) clearTimeout(timer)
  timer = null
  if (!dirty || !drafts) return
  dirty = false
  store(STORAGE_KEYS.drafts, JSON.stringify(drafts))
}

export function saveDraft(key: string, text: string): void {
  const before = loadDrafts()
  if ((before[key]?.text ?? '') === text) return
  drafts = withDraft(before, key, text, Date.now())
  dirty = true
  timer ??= setTimeout(flushDrafts, WRITE_DELAY_MS)
}

/** Messages sent, oldest first. */
export function getSentHistory(): readonly string[] {
  sent ??= parseSentHistory(stored(STORAGE_KEYS.sentHistory))
  return sent
}

export function rememberSent(text: string): void {
  sent = pushHistory(getSentHistory(), text)
  store(STORAGE_KEYS.sentHistory, JSON.stringify(sent))
}

/** The page going away or out of sight may not come back (a phone kills hidden tabs): writes what is pending. */
export function startDraftFlush(): () => void {
  const onHide = (): void => {
    if (document.visibilityState === 'hidden') flushDrafts()
  }
  addEventListener('pagehide', flushDrafts)
  document.addEventListener('visibilitychange', onHide)
  return () => {
    removeEventListener('pagehide', flushDrafts)
    document.removeEventListener('visibilitychange', onHide)
  }
}

/** Forgets what was read and what is pending, so the next read comes from the storage again (tests). */
export function resetDrafts(): void {
  if (timer !== null) clearTimeout(timer)
  timer = null
  dirty = false
  drafts = null
  sent = null
}
