import { afterEach, describe, expect, it, vi } from 'vitest'
import { chipFromFile, imageChip } from './lib/claudeAttachments'
import { click, unmountAll } from '../test/dom'
import { mountWithHosts } from '../test/hosts'
import { AttachmentChips } from './AttachmentChips'

afterEach(unmountAll)

describe('AttachmentChips', () => {
  it('shows the size of a file that has one, and nothing for a file or folder without one', () => {
    const chips = [
      chipFromFile({ path: '/w/a.ts', name: 'a.ts', size: 2048 }),
      chipFromFile({ path: 'src/b.ts', name: 'b.ts', size: 0 }),
      chipFromFile({ path: 'src', name: 'src/', size: 0 })
    ]
    const host = mountWithHosts(<AttachmentChips chips={chips} onRemove={vi.fn()} />)
    const sizes = (name: string): string | undefined =>
      host.querySelector(`[data-name="${name}"] .claude-attachment-size`)?.textContent
    expect(sizes('a.ts')).toBe('2 KB')
    expect(sizes('b.ts')).toBeUndefined()
    expect(sizes('src/')).toBeUndefined()
    expect(host.querySelector('[data-name="b.ts"]')?.textContent).not.toContain('0 B')
  })

  it('removes a chip by its key and previews an image', () => {
    const onRemove = vi.fn()
    const file = chipFromFile({ path: 'a.ts', name: 'a.ts', size: 10 })
    const image = imageChip({ mediaType: 'image/png', data: 'AAAA' }, 'shot.png', 4)
    const host = mountWithHosts(<AttachmentChips chips={[file, image]} onRemove={onRemove} />)
    click(host.querySelector('[data-name="a.ts"] button')!)
    expect(onRemove).toHaveBeenCalledWith(file.key)
    click(host.querySelector('[data-name="shot.png"] .claude-image-open')!)
    expect(document.body.querySelector('.image-lightbox')).not.toBeNull()
  })

  it('renders nothing without chips', () => {
    const host = mountWithHosts(<AttachmentChips chips={[]} onRemove={vi.fn()} />)
    expect(host.querySelector('.claude-images')).toBeNull()
  })
})
