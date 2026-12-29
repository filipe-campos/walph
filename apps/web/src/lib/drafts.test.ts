import { describe, expect, it } from 'vitest'
import { DRAFT_TTL_MS, MAX_DRAFTS, parseDrafts, parseSentHistory, withDraft, type Drafts } from './drafts'

const NOW = 1_000_000_000_000

describe('parseDrafts', () => {
  it('reads what was stored', () => {
    const raw = JSON.stringify({ a: { text: 'hello', at: NOW - 1000 } })
    expect(parseDrafts(raw, NOW)).toEqual({ a: { text: 'hello', at: NOW - 1000 } })
  })

  it('drops empty, expired and malformed entries', () => {
    const raw = JSON.stringify({
      ok: { text: 'x', at: NOW },
      empty: { text: '', at: NOW },
      old: { text: 'x', at: NOW - DRAFT_TTL_MS - 1 },
      noText: { at: NOW },
      wrong: 'text'
    })
    expect(Object.keys(parseDrafts(raw, NOW))).toEqual(['ok'])
  })

  it('answers nothing for missing or broken storage', () => {
    expect(parseDrafts(null, NOW)).toEqual({})
    expect(parseDrafts('{not json', NOW)).toEqual({})
    expect(parseDrafts('[1]', NOW)).toEqual({})
  })
})

describe('withDraft', () => {
  it('sets a draft and forgets it when the text is empty', () => {
    const one = withDraft({}, 'a', 'text', NOW)
    expect(one).toEqual({ a: { text: 'text', at: NOW } })
    expect(withDraft(one, 'a', '', NOW)).toEqual({})
  })

  it('keeps only the most recently edited drafts past the limit', () => {
    let drafts: Drafts = {}
    for (let i = 0; i < MAX_DRAFTS + 3; i++) drafts = withDraft(drafts, `k${i}`, 'x', NOW + i)
    const keys = Object.keys(drafts)
    expect(keys).toHaveLength(MAX_DRAFTS)
    expect(keys).not.toContain('k0')
    expect(keys).toContain(`k${MAX_DRAFTS + 2}`)
  })
})

describe('parseSentHistory', () => {
  it('keeps the strings', () => {
    expect(parseSentHistory(JSON.stringify(['a', 3, 'b']))).toEqual(['a', 'b'])
    expect(parseSentHistory(null)).toEqual([])
    expect(parseSentHistory('nope')).toEqual([])
    expect(parseSentHistory('{}')).toEqual([])
  })
})
