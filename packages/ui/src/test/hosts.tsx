import type { ReactElement } from 'react'
import { vi } from 'vitest'
import type { ClaudeConversation } from '@shared/claude/conversation'
import { ClaudeHostContext, type ClaudeHost } from '../claude/claudeHost'
import { createAgentTimes } from '../claude/lib/claudeAgents'
import { browserUiHost, type UiHost } from '../host'
import { UiHostProvider } from '../UiHostProvider'
import { mount } from './dom'

export function fakeUiHost(overrides: Partial<UiHost> = {}): UiHost {
  return { ...browserUiHost(), copyText: vi.fn(() => Promise.resolve(true)), openExternal: vi.fn(), ...overrides }
}

/** Host over a fixed set of conversations; every action is a spy that succeeds. */
export function fakeClaudeHost(
  overrides: Partial<ClaudeHost> = {},
  conversations: readonly ClaudeConversation[] = []
): ClaudeHost {
  const find = (id: string | null): ClaudeConversation | undefined => conversations.find((c) => c.id === id)
  return {
    root: null,
    allowBypassPermissions: false,
    agentTimes: createAgentTimes(),
    useConversationField: (id, pick, fallback) => {
      const conversation = find(id)
      return conversation ? pick(conversation) : fallback
    },
    hasConversation: (id) => find(id) !== undefined,
    isCardVisible: () => true,
    respond: vi.fn(() => Promise.resolve(true)),
    stopTask: vi.fn(() => Promise.resolve(true)),
    setMode: vi.fn(),
    setModel: vi.fn(),
    setEffort: vi.fn(),
    ...overrides
  }
}

/** Mounts `node` inside both hosts (`unmountAll()` in `afterEach` unmounts it). */
export function mountWithHosts(node: ReactElement, hosts: { ui?: UiHost; claude?: ClaudeHost } = {}): HTMLElement {
  return mount(
    <UiHostProvider host={hosts.ui ?? fakeUiHost()}>
      <ClaudeHostContext.Provider value={hosts.claude ?? fakeClaudeHost()}>{node}</ClaudeHostContext.Provider>
    </UiHostProvider>
  )
}
