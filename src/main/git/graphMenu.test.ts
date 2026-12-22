import { describe, expect, it, vi } from 'vitest'
vi.mock('../window/nativeUi', () => ({ popupChoice: vi.fn() }))

import { graphMenuItems, parseGraphMenuOptions } from './graphMenu'

const HASH = 'a'.repeat(40)

describe('parseGraphMenuOptions', () => {
  it('keeps a valid hash and the branch names', () => {
    expect(parseGraphMenuOptions({ hash: HASH, branches: ['main', 'feat'], currentBranch: 'main' })).toEqual({
      hash: HASH,
      branches: ['main', 'feat'],
      currentBranch: 'main'
    })
  })

  it('drops non-string branches and a non-string current branch', () => {
    const options = parseGraphMenuOptions({ hash: HASH, branches: ['a', 1, '', null], currentBranch: 3 })
    expect(options).toEqual({ hash: HASH, branches: ['a'], currentBranch: null })
  })

  it.each([undefined, null, '--output=x', 'xyz', 'abc', 'a'.repeat(65), 42])('rejects the hash %s', (hash) => {
    expect(() => parseGraphMenuOptions({ hash, branches: [] })).toThrow(/Commit inválido/)
  })

  it('rejects a non-object', () => {
    expect(() => parseGraphMenuOptions('x')).toThrow(/Commit inválido/)
  })
})

describe('graphMenuItems', () => {
  const labels = (items: ReturnType<typeof graphMenuItems>): (string | undefined)[] =>
    items.map((i) => ('label' in i ? i.label : undefined))

  it('offers one checkout per local branch, the current one disabled', () => {
    const items = graphMenuItems({ hash: HASH, branches: ['main', 'a&b'], currentBranch: 'main' })
    expect(labels(items).slice(0, 2)).toEqual(['Fazer checkout de main', 'Fazer checkout de a&&b'])
    expect(items[0]).toMatchObject({ enabled: false })
    expect(items[1]).toMatchObject({ enabled: true, value: { kind: 'checkoutBranch', branch: 'a&b' } })
  })

  it('flattens control characters of a branch name used as a label', () => {
    const items = graphMenuItems({ hash: HASH, branches: ['a\nb'], currentBranch: null })
    expect(labels(items)[0]).toBe('Fazer checkout de a b')
  })

  it('without local branches offers the detached checkout', () => {
    const items = graphMenuItems({ hash: HASH, branches: [], currentBranch: null })
    expect(items[0]).toMatchObject({ value: { kind: 'checkoutDetached' } })
    expect(labels(items)).toContain('Copiar mensagem')
    expect(items.filter((i) => !('value' in i))).toHaveLength(1)
  })
})
