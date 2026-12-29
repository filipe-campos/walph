import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushDrafts, getDraft, getSentHistory, rememberSent, resetDrafts, saveDraft, startDraftFlush } from './drafts'
import { STORAGE_KEYS } from './lib/preferences'

const stored = (): Record<string, { text: string }> =>
  JSON.parse(localStorage.getItem(STORAGE_KEYS.drafts) ?? '{}') as Record<string, { text: string }>

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  resetDrafts()
})
afterEach(() => {
  vi.useRealTimers()
  localStorage.clear()
  resetDrafts()
})

describe('drafts', () => {
  it('reads a draft from memory at once and writes it a moment after the last keystroke', () => {
    saveDraft('c1', 'half')
    saveDraft('c1', 'half written')
    expect(getDraft('c1')).toBe('half written')
    expect(getDraft('c2')).toBe('')
    expect(localStorage.getItem(STORAGE_KEYS.drafts)).toBeNull()
    vi.advanceTimersByTime(299)
    expect(localStorage.getItem(STORAGE_KEYS.drafts)).toBeNull()
    vi.advanceTimersByTime(1)
    expect(stored()['c1']?.text).toBe('half written')
  })

  it('writes once for a burst of keystrokes', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    for (const text of ['a', 'ab', 'abc']) saveDraft('c1', text)
    vi.advanceTimersByTime(1000)
    expect(setItem.mock.calls.filter(([key]) => key === STORAGE_KEYS.drafts)).toHaveLength(1)
  })

  it('keeps a draft across a reload once it was written', () => {
    saveDraft('c1', 'kept')
    flushDrafts()
    resetDrafts()
    expect(getDraft('c1')).toBe('kept')
  })

  it('forgets a draft that was emptied', () => {
    saveDraft('c1', 'x')
    flushDrafts()
    saveDraft('c1', '')
    flushDrafts()
    resetDrafts()
    expect(getDraft('c1')).toBe('')
    expect(stored()).toEqual({})
  })

  it('does not write when the text did not change or nothing is pending', () => {
    saveDraft('c1', 'x')
    flushDrafts()
    localStorage.removeItem(STORAGE_KEYS.drafts)
    saveDraft('c1', 'x')
    flushDrafts()
    expect(localStorage.getItem(STORAGE_KEYS.drafts)).toBeNull()
  })

  it('writes what is pending when the page is hidden or closed, and only then', () => {
    const stop = startDraftFlush()
    saveDraft('c1', 'before hiding')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(localStorage.getItem(STORAGE_KEYS.drafts)).toBeNull()
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(stored()['c1']?.text).toBe('before hiding')
    saveDraft('c1', 'before closing')
    dispatchEvent(new Event('pagehide'))
    expect(stored()['c1']?.text).toBe('before closing')
    stop()
    saveDraft('c1', 'after stopping')
    dispatchEvent(new Event('pagehide'))
    expect(stored()['c1']?.text).toBe('before closing')
  })

  it('does not fail when the browser blocks the storage or refuses to write', () => {
    const blocked = vi.spyOn(globalThis, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    expect(getDraft('c1')).toBe('')
    expect(() => {
      saveDraft('c1', 'x')
      flushDrafts()
      rememberSent('hello')
    }).not.toThrow()
    expect(getDraft('c1')).toBe('x')
    expect(getSentHistory()).toEqual(['hello'])
    blocked.mockRestore()
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota')
    })
    expect(() => {
      saveDraft('c1', 'y')
      flushDrafts()
    }).not.toThrow()
    setItem.mockRestore()
  })
})

describe('sent history', () => {
  it('remembers the messages sent, newest last, without repeating the last one', () => {
    rememberSent('one')
    rememberSent('two')
    rememberSent('two')
    expect(getSentHistory()).toEqual(['one', 'two'])
    resetDrafts()
    expect(getSentHistory()).toEqual(['one', 'two'])
  })
})
