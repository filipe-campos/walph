import { describe, expect, it } from 'vitest'
import {
  parseLanguage,
  parseTheme,
  readFlag,
  readLanguage,
  readTheme,
  STORAGE_KEYS,
  themeKindOf,
  write
} from './preferences'

const memory = (initial: Record<string, string> = {}) => {
  const data = new Map(Object.entries(initial))
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) }
}

describe('preferences', () => {
  it('accepts only the known values and defaults to the system', () => {
    expect(parseLanguage('en')).toBe('en')
    expect(parseLanguage('pt-BR')).toBe('pt-BR')
    expect(parseLanguage('fr')).toBe('system')
    expect(parseLanguage(null)).toBe('system')
    expect(parseTheme('light')).toBe('light')
    expect(parseTheme('dark')).toBe('dark')
    expect(parseTheme('sepia')).toBe('system')
  })

  it('reads what was written', () => {
    const storage = memory()
    write(storage, STORAGE_KEYS.language, 'es')
    write(storage, STORAGE_KEYS.theme, 'light')
    write(storage, STORAGE_KEYS.notifyPromptDismissed, '1')
    expect(readLanguage(storage)).toBe('es')
    expect(readTheme(storage)).toBe('light')
    expect(readFlag(storage, STORAGE_KEYS.notifyPromptDismissed)).toBe(true)
    expect(readFlag(memory(), STORAGE_KEYS.notifyPromptDismissed)).toBe(false)
  })

  it('survives a storage that throws', () => {
    const broken = {
      getItem: () => {
        throw new Error('denied')
      },
      setItem: () => {
        throw new Error('full')
      }
    }
    expect(readLanguage(broken)).toBe('system')
    expect(() => write(broken, 'k', 'v')).not.toThrow()
  })

  it('resolves the system theme from the media query', () => {
    expect(themeKindOf('system', true)).toBe('light')
    expect(themeKindOf('system', false)).toBe('dark')
    expect(themeKindOf('dark', true)).toBe('dark')
    expect(themeKindOf('light', false)).toBe('light')
  })
})
