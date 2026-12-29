import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ClaudePermissionRequest } from '@shared/types'
import { click, getByRole, queryAllByRole, typeInto, unmountAll } from '../test/dom'
import { fakeClaudeHost, mountWithHosts } from '../test/hosts'
import { PermissionCard } from './PermissionCards'
import type { ClaudeHost } from './claudeHost'

const ID = 'c1'

type EditRequest = Extract<ClaudePermissionRequest, { kind: 'edit' }>

const edit: EditRequest = {
  kind: 'edit',
  requestId: 'r1',
  toolName: 'Edit',
  path: '/work/src/a.ts',
  original: 'one\ntwo\nthree\n',
  proposed: 'one\n2\nthree\n',
  isNewFile: false
}

afterEach(unmountAll)

function mountCard(request: ClaudePermissionRequest, claude: Partial<ClaudeHost> = {}): ClaudeHost {
  const host = fakeClaudeHost({ root: '/work', ...claude })
  mountWithHosts(<PermissionCard conversationId={ID} request={request} />, { claude: host })
  return host
}

const button = (name: string): HTMLElement => getByRole(document.body, 'button', name)

describe('PermissionCard: tool', () => {
  it('Allow and Deny answer through the host', () => {
    const host = mountCard({
      kind: 'tool',
      requestId: 'r1',
      toolName: 'Bash',
      input: { command: 'ls' },
      title: 'Run ls',
      canAlwaysAllow: false,
      canAllowInWorkspace: false
    })
    click(button('Permitir'))
    expect(host.respond).toHaveBeenCalledWith(ID, 'r1', { behavior: 'allow' })
    click(button('Negar'))
    expect(host.respond).toHaveBeenLastCalledWith(ID, 'r1', { behavior: 'deny' })
  })

  it('names the comment field, which a placeholder alone does not', () => {
    mountCard({
      kind: 'tool',
      requestId: 'r1',
      toolName: 'Bash',
      input: { command: 'ls' },
      title: 'Run ls',
      canAlwaysAllow: false,
      canAllowInWorkspace: false
    })
    expect(getByRole(document.body, 'textbox', 'Comentário para o Claude (opcional, ao negar)')).toBeDefined()
  })
})

describe('PermissionCard: edit without a diff view of its own', () => {
  it('shows the diff inline and answers through the host', () => {
    const host = mountCard(edit)
    const diff = getByRole(document.body, 'group', 'src/a.ts')
    expect([...diff.querySelectorAll('.claude-dl.add, .claude-dl.del')].map((l) => l.textContent)).toEqual([
      '−two',
      '+2'
    ])
    click(button('Aceitar'))
    expect(host.respond).toHaveBeenCalledWith(ID, 'r1', { behavior: 'allow' })
  })

  it('Reject carries the comment back to Claude', () => {
    const host = mountCard(edit)
    typeInto(
      getByRole(document.body, 'textbox', 'Comentário para o Claude (opcional, ao negar)') as HTMLInputElement,
      ' keep it '
    )
    click(button('Rejeitar'))
    expect(host.respond).toHaveBeenCalledWith(ID, 'r1', { behavior: 'deny', message: 'keep it' })
  })

  it('a new file is all additions', () => {
    mountCard({ ...edit, original: '', proposed: 'a\nb\n', isNewFile: true })
    const lines = [...document.querySelectorAll('.claude-edit-diff .claude-dl')]
    expect(lines.map((l) => l.className)).toEqual(['claude-dl add', 'claude-dl add'])
  })

  it('a long diff is cut until "Show all"', () => {
    const many = Array.from({ length: 300 }, (_, i) => `line ${i}`).join('\n')
    mountCard({ ...edit, original: '', proposed: many, isNewFile: true })
    expect(document.querySelectorAll('.claude-edit-diff .claude-dl')).toHaveLength(200)
    click(button('Mostrar tudo (300 linhas)'))
    expect(document.querySelectorAll('.claude-edit-diff .claude-dl')).toHaveLength(300)
  })
})

describe('PermissionCard: edit reviewed by the app', () => {
  it('opens the diff view and leaves accepting and rejecting to the app', () => {
    const editReview = { openDiff: vi.fn(), accept: vi.fn(), reject: vi.fn() }
    const host = mountCard(edit, { editReview })
    expect(document.querySelector('.claude-edit-diff')).toBeNull()
    expect(queryAllByRole(document.body, 'textbox')).toHaveLength(0)
    click(button('Ver diff'))
    expect(editReview.openDiff).toHaveBeenCalledWith(ID, edit)
    click(button('Aceitar'))
    expect(editReview.accept).toHaveBeenCalledWith(ID, 'r1')
    click(button('Rejeitar'))
    expect(editReview.reject).toHaveBeenCalledWith(ID, 'r1', '')
    expect(host.respond).not.toHaveBeenCalled()
  })
})

describe('PermissionCard: plan', () => {
  it('approving sends the chosen run mode', () => {
    const host = mountCard({ kind: 'plan', requestId: 'r1', plan: '# Plan' })
    click(getByRole(document.body, 'radio', 'Edit automatically'))
    click(button('Aprovar e executar'))
    expect(host.respond).toHaveBeenCalledWith(ID, 'r1', { behavior: 'allow', mode: 'acceptEdits' })
  })
})
