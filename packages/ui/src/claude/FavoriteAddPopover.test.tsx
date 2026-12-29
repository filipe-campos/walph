import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ClaudeSlashCommand } from '@shared/types'
import { click, settle, typeInto, unmountAll } from '../test/dom'
import { mountWithHosts } from '../test/hosts'
import { FavoriteAddPopover } from './FavoriteAddPopover'

const cmd = (name: string, scope: ClaudeSlashCommand['scope'] = 'project'): ClaudeSlashCommand => ({
  name,
  description: `${name} things`,
  argumentHint: '',
  scope
})

const options = (): string[] =>
  [...document.querySelectorAll('[data-command]')].map((el) => el.getAttribute('data-command') ?? '')

function mountPopover(props: Partial<Parameters<typeof FavoriteAddPopover>[0]> = {}): void {
  mountWithHosts(
    <FavoriteAddPopover
      commands={[cmd('review'), cmd('compact', 'builtin'), cmd('deploy', 'user')]}
      loadFresh={() => Promise.resolve(null)}
      taken={new Set()}
      full={false}
      onAdd={vi.fn()}
      onClose={vi.fn()}
      {...props}
    />
  )
}

afterEach(unmountAll)

describe('FavoriteAddPopover', () => {
  it('lists the commands that are not favorites yet, project ones first', async () => {
    mountPopover({ taken: new Set(['deploy']) })
    await settle()
    expect(options()).toEqual(['review', 'compact'])
  })

  it('prefers the list it rereads on open over the one it was given', async () => {
    mountPopover({ loadFresh: () => Promise.resolve([cmd('fresh')]) })
    await settle()
    expect(options()).toEqual(['fresh'])
  })

  it('adds the picked command with the picked icon and closes', async () => {
    const onAdd = vi.fn()
    const onClose = vi.fn()
    mountPopover({ onAdd, onClose })
    await settle()
    click(document.querySelector('[data-command="compact"]')!)
    click(document.querySelector('[data-icon="rocket"]')!)
    click([...document.querySelectorAll('button')].find((b) => b.textContent === 'Adicionar')!)
    expect(onAdd).toHaveBeenCalledExactlyOnceWith({ name: 'compact', icon: 'rocket' })
    expect(onClose).toHaveBeenCalledWith(true)
  })

  it('takes the first match when nothing was picked, and filters by name or description', async () => {
    const onAdd = vi.fn()
    mountPopover({ onAdd })
    await settle()
    typeInto(document.querySelector<HTMLInputElement>('[role="searchbox"]')!, 'deploy')
    expect(options()).toEqual(['deploy'])
    click([...document.querySelectorAll('button')].find((b) => b.textContent === 'Adicionar')!)
    expect(onAdd).toHaveBeenCalledWith({ name: 'deploy', icon: 'bolt' })
  })

  it('refuses another favorite when the list is full', async () => {
    const onAdd = vi.fn()
    mountPopover({ full: true, onAdd })
    await settle()
    const add = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Adicionar')!
    expect(add.hasAttribute('disabled')).toBe(true)
    click(add)
    expect(onAdd).not.toHaveBeenCalled()
  })

  it('says so when every command is already a favorite', async () => {
    mountPopover({ taken: new Set(['review', 'compact', 'deploy']) })
    await settle()
    expect(document.body.textContent).toContain('Todos os commands já estão nos favoritos.')
  })
})
