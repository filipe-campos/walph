import { afterEach, describe, expect, it, vi } from 'vitest'
import { downloadText, safeFileName } from './download'

afterEach(() => vi.useRealTimers())

describe('safeFileName', () => {
  it('replaces what a file system refuses and falls back for an empty name', () => {
    expect(safeFileName('a/b\\c:d*e?.md', 'x.md')).toBe('a_b_c_d_e_.md')
    expect(safeFileName('  ', 'x.md')).toBe('x.md')
    expect(safeFileName('..', 'x.md')).toBe('x.md')
    expect(safeFileName('chat 1.md', 'x.md')).toBe('chat 1.md')
  })
})

describe('downloadText', () => {
  it('clicks a link to a Blob with the name and releases the URL later', async () => {
    vi.useFakeTimers()
    const seen: Array<{ download: string; href: string; attached: boolean }> = []
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      seen.push({ download: this.download, href: this.href, attached: this.isConnected })
    })
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x')
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
    downloadText('chat.md', '# hi')
    expect(click).toHaveBeenCalledTimes(1)
    expect(seen).toEqual([{ download: 'chat.md', href: 'blob:x', attached: true }])
    expect(await (create.mock.calls[0]?.[0] as Blob).text()).toBe('# hi')
    expect(document.querySelector('a[download]')).toBeNull()
    expect(revoke).not.toHaveBeenCalled()
    vi.advanceTimersByTime(10_000)
    expect(revoke).toHaveBeenCalledWith('blob:x')
  })
})
