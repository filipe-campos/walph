import { describe, expect, it } from 'vitest'
import { localCommandOf } from './localCommands'

describe('localCommandOf', () => {
  it('recognizes each bare local command, with surrounding spaces', () => {
    expect(localCommandOf('/clear')).toBe('clear')
    expect(localCommandOf('  /mcp ')).toBe('mcp')
    expect(localCommandOf('/usage')).toBe('usage')
    expect(localCommandOf('/login')).toBe('login')
    expect(localCommandOf('/logout\n')).toBe('logout')
  })

  it('ignores commands with arguments, other commands and plain text', () => {
    expect(localCommandOf('/clear now')).toBeNull()
    expect(localCommandOf('/compact')).toBeNull()
    expect(localCommandOf('clear')).toBeNull()
    expect(localCommandOf('/')).toBeNull()
    expect(localCommandOf('')).toBeNull()
  })
})
