import { describe, expect, it } from 'vitest'
import { navigateTarget } from './swMessage'

describe('navigateTarget', () => {
  it('accepts an app path only', () => {
    expect(navigateTarget({ type: 'navigate', url: '/d/a/w/b/c/c1' })).toBe('/d/a/w/b/c/c1')
    expect(navigateTarget({ type: 'navigate', url: '//evil.example/x' })).toBeNull()
    expect(navigateTarget({ type: 'navigate', url: 'https://evil.example' })).toBeNull()
    expect(navigateTarget({ type: 'other', url: '/x' })).toBeNull()
    expect(navigateTarget(null)).toBeNull()
    expect(navigateTarget('/x')).toBeNull()
  })
})
