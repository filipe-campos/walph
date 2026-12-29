import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { setLocale, type Locale } from '@shared/i18n'
import { browserUiHost, useT, useUiHost } from './host'
import { UiHostProvider } from './UiHostProvider'
import { click, getByRole, mount, unmountAll } from './test/dom'

afterEach(() => {
  unmountAll()
  setLocale('pt-BR')
})

function Probe() {
  const t = useT()
  return <span>{`${t.common.cancel}|${useUiHost().platform}`}</span>
}

describe('UiHost', () => {
  it('useT follows the language the host announces', () => {
    function App() {
      const [locale, set] = useState<Locale>('pt-BR')
      return (
        <UiHostProvider host={{ ...browserUiHost(), locale, platform: 'darwin' }}>
          <Probe />
          <button
            onClick={() => {
              setLocale('en')
              set('en')
            }}
          >
            switch
          </button>
        </UiHostProvider>
      )
    }
    mount(<App />)
    expect(document.body.textContent).toContain('Cancelar|darwin')
    click(getByRole(document.body, 'button', 'switch'))
    expect(document.body.textContent).toContain('Cancel|darwin')
  })

  it('the browser host works without a provider', () => {
    mount(<Probe />)
    expect(document.body.textContent).toMatch(/^Cancelar\|(darwin|linux|win32)$/)
  })
})
