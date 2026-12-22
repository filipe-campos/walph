import { beforeAll, describe, expect, it, vi } from 'vitest'
import { fakeWebContents } from '../testing/fakeIpc'

const harness = await vi.hoisted(async () => (await import('../testing/fakeIpc')).createIpcHarness())
const popupChoice = vi.hoisted(() => vi.fn())

vi.mock('electron', () => harness.electronMock)
vi.mock('../window/nativeUi', () => ({ popupChoice }))

const options = { hasOthers: true, hasRight: true, hasSaved: true, hasPath: true, isFile: true, canCompare: false }
const values = (): unknown[] => (popupChoice.mock.calls.at(-1)?.[1] as { value?: unknown }[]).map((i) => i.value)

beforeAll(async () => {
  const { registerTabsHandlers } = await import('./tabs')
  registerTabsHandlers()
})

describe('tabs:contextMenu', () => {
  it('shows the path items for a tab with a path', async () => {
    await harness.invoke('tabs:contextMenu', fakeWebContents(), options)
    expect(values()).toEqual(expect.arrayContaining(['copyPath', 'copyRelativePath', 'reveal', 'selectForCompare']))
  })

  it('hides the path items without a path and when the flag is not true', async () => {
    await harness.invoke('tabs:contextMenu', fakeWebContents(), { ...options, hasPath: false, isFile: false })
    expect(values()).toEqual(['close', 'closeOthers', 'closeRight', 'closeSaved'])
    await harness.invoke('tabs:contextMenu', fakeWebContents(), { ...options, hasPath: 'yes' })
    expect(values()).not.toContain('copyPath')
  })
})
