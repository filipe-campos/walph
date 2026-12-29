import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { click, mount, queryAllByRole, unmountAll } from '@ui/test/dom'
import { ToastStack } from './ToastStack'
import { UiHostProvider } from './UiHostProvider'
import { get } from '../store'
import { notify } from '../toasts'
import { resetStore } from '../test/helpers'

const render = (): void =>
  void mount(
    <UiHostProvider>
      <ToastStack />
    </UiHostProvider>
  )
const region = (): HTMLElement => document.querySelector<HTMLElement>('[data-testid="toasts"]')!

beforeEach(resetStore)
afterEach(() => {
  unmountAll()
  resetStore()
})

describe('ToastStack', () => {
  it('keeps its live region mounted while there is nothing to say', () => {
    render()
    expect(region().getAttribute('aria-live')).toBe('polite')
    expect(region().children).toHaveLength(0)
  })

  it('renders in body, outside the inert app root, as text plus a dismiss button', () => {
    const root = document.createElement('div')
    root.id = 'root'
    root.setAttribute('inert', '')
    document.body.append(root)
    render()
    act(() => notify('Could not save', 'error'))
    expect(region().parentElement).toBe(document.body)
    expect(root.contains(region())).toBe(false)
    const toast = region().querySelector('[data-testid="toast"]')!
    expect(toast.tagName).toBe('DIV')
    expect(toast.querySelector('.toast-text')?.textContent).toBe('Could not save')
    expect(toast.classList.contains('toast-error')).toBe(true)
    root.remove()
  })

  it('dismisses a toast with its button', () => {
    render()
    act(() => {
      notify('first')
      notify('second')
    })
    const buttons = queryAllByRole(region(), 'button', 'Dispensar aviso')
    expect(buttons).toHaveLength(2)
    click(buttons[0])
    expect(get().toasts.map((toast) => toast.text)).toEqual(['second'])
    expect(region().textContent).toBe('second')
  })
})
