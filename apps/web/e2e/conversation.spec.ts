import type { Page } from '@playwright/test'
import { ASSISTANT_TEXT, USER_TEXT, WORKSPACE_ID } from './support/fakeDesktop'
import { expect, test } from './support/fixtures'
import { conversationPath, openLiveConversation } from './support/steps'

const setVisibility = (page: Page, state: 'hidden' | 'visible'): Promise<void> =>
  page.evaluate((next) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => next })
    document.dispatchEvent(new Event('visibilitychange'))
  }, state)

test.describe('conversation', () => {
  test.beforeEach(async ({ pairedPage: page, desktop }) => {
    await openLiveConversation(page, desktop)
  })

  test('shows the messages and the pending requests', async ({ pairedPage: page }) => {
    const timeline = page.locator('.claude-timeline')
    await expect(page.getByTestId('conversation-title')).toContainText(USER_TEXT)
    await expect(timeline).toContainText(USER_TEXT)
    await expect(timeline).toContainText(ASSISTANT_TEXT)
    await expect(page.locator('.claude-card[data-request-id="p1"]')).toBeVisible()
    await expect(page.locator('.claude-card[data-request-id="q1"]')).toBeVisible()
  })

  test('the back button returns to the workspace', async ({ pairedPage: page }) => {
    await page.getByTestId('back-button').click()
    await expect(page.getByTestId('new-session')).toBeVisible()
  })

  test('approving a permission answers the desktop and the card goes away when it is resolved', async ({
    pairedPage: page,
    desktop
  }) => {
    const card = page.locator('.claude-card[data-request-id="p1"]')
    await card.getByRole('button', { name: 'Permitir', exact: true }).click()
    const call = await desktop.waitForCall('respond', (args) => args[2] === 'p1')
    expect(call.args).toEqual([WORKSPACE_ID, 'c1', 'p1', { behavior: 'allow' }])
    desktop.emitClaude(WORKSPACE_ID, { type: 'permissionResolved', id: 'c1', requestId: 'p1' })
    await expect(card).toHaveCount(0)
    await expect(page.locator('.claude-card[data-request-id="q1"]')).toBeVisible()
  })

  test('answering a question sends the chosen option', async ({ pairedPage: page, desktop }) => {
    const card = page.locator('.claude-card[data-request-id="q1"]')
    await card.getByRole('radio', { name: /Zod/ }).click()
    await card.getByRole('button', { name: 'Responder', exact: true }).click()
    const call = await desktop.waitForCall('respond', (args) => args[2] === 'q1')
    expect(call.args).toEqual([WORKSPACE_ID, 'c1', 'q1', { behavior: 'answer', answers: { a: ['Zod'] } }])
    desktop.emitClaude(WORKSPACE_ID, { type: 'permissionResolved', id: 'c1', requestId: 'q1' })
    await expect(card).toHaveCount(0)
  })

  test('sends a prompt', async ({ pairedPage: page, desktop }) => {
    const input = page.getByTestId('claude-input')
    await input.fill('run the tests')
    await page.getByTestId('claude-send').click()
    const call = await desktop.waitForCall('send')
    expect(call.args).toEqual([WORKSPACE_ID, 'c1', { text: 'run the tests', images: [] }])
    await expect(input).toHaveValue('')
  })

  test('/clear replaces the session: a new one with the same settings opens and the old one closes', async ({
    pairedPage: page,
    desktop
  }) => {
    await page.getByTestId('claude-input').fill('/clear')
    await page.getByTestId('claude-send').click()
    const call = await desktop.waitForCall('open')
    expect(call.args).toEqual([WORKSPACE_ID, { model: 'opus', permissionMode: 'default', effort: 'medium' }])
    await expect(page).toHaveURL(conversationPath(desktop, 'c2'))
    const closed = await desktop.waitForCall('close')
    expect(closed.args).toEqual([WORKSPACE_ID, 'c1'])
    expect(desktop.callsOf('send')).toEqual([])
    // The old session is not left behind in the history: back goes to the workspace.
    await page.getByTestId('back-button').click()
    await expect(page.getByTestId('new-session')).toBeVisible()
  })

  test('shows a streamed answer and then the final message once', async ({ pairedPage: page, desktop }) => {
    const timeline = page.locator('.claude-timeline')
    await expect(timeline).toContainText(ASSISTANT_TEXT)
    await expect.poll(() => desktop.interest.some((t) => t.conversationId === 'c1')).toBe(true)

    desktop.emitClaude(WORKSPACE_ID, { type: 'status', id: 'c1', status: 'working' })
    desktop.emitClaude(WORKSPACE_ID, { type: 'delta', id: 'c1', index: 0, kind: 'text', text: 'Checking the ' })
    desktop.emitClaude(WORKSPACE_ID, { type: 'delta', id: 'c1', index: 0, kind: 'text', text: 'session store' })
    await expect(timeline).toContainText('Checking the session store')

    desktop.emitClaude(WORKSPACE_ID, {
      type: 'message',
      id: 'c1',
      message: {
        uuid: 'm3',
        role: 'assistant',
        blocks: [{ type: 'text', text: 'Checking the session store found the bug.' }],
        parentToolUseId: null
      }
    })
    desktop.emitClaude(WORKSPACE_ID, { type: 'status', id: 'c1', status: 'idle' })
    await expect(timeline.getByText('Checking the session store')).toHaveCount(1)
    await expect(timeline).toContainText('found the bug.')
  })

  test('colors a code block with the syntax tokens and the page raises no policy violation', async ({
    pairedPage: page,
    desktop
  }) => {
    const violations: string[] = []
    page.on('console', (message) => {
      if (message.text().includes('Content Security Policy')) violations.push(message.text())
    })
    desktop.emitClaude(WORKSPACE_ID, {
      type: 'message',
      id: 'c1',
      message: {
        uuid: 'm-code',
        role: 'assistant',
        blocks: [{ type: 'text', text: 'Use this:\n\n```ts\nconst answer = 42\n```' }],
        parentToolUseId: null
      }
    })
    const keyword = page.locator('.claude-timeline pre code .tok-keyword').first()
    await expect(keyword).toHaveText('const')
    await expect(keyword).toHaveCSS('color', /rgb/)
    expect(violations).toEqual([])
  })

  test('the mode menu changes the mode and does not offer bypass', async ({ pairedPage: page, desktop }) => {
    await page.getByTestId('claude-mode-chip').click()
    await expect(
      page.locator('[data-mode="bypassPermissions"]:not([disabled]):not([aria-disabled="true"])')
    ).toHaveCount(0)
    await page.locator('[data-mode="plan"]').click()
    const call = await desktop.waitForCall('setPermissionMode')
    expect(call.args).toEqual([WORKSPACE_ID, 'c1', 'plan'])
    await expect(page.getByTestId('claude-mode-chip')).toHaveAttribute('aria-label', /Plan/)
  })

  test('changing to a model that lacks the current effort resets the effort', async ({ pairedPage: page, desktop }) => {
    await page.getByTestId('claude-model-chip').click()
    await page.locator('[data-model="sonnet"]').click()
    const model = await desktop.waitForCall('setModel')
    expect(model.args).toEqual([WORKSPACE_ID, 'c1', 'sonnet'])
    const effort = await desktop.waitForCall('setEffort')
    expect(effort.args).toEqual([WORKSPACE_ID, 'c1', null])
    await expect(page.getByTestId('claude-model-chip')).toHaveAttribute('aria-label', /Sonnet/)
  })

  test('stops following the conversation while the page is hidden and follows it again when shown', async ({
    pairedPage: page,
    desktop
  }) => {
    const following = (): boolean => desktop.interest.some((target) => target.conversationId === 'c1')
    await expect.poll(following).toBe(true)
    await setVisibility(page, 'hidden')
    await expect.poll(following).toBe(false)
    const reads = desktop.callsOf('snapshot').length
    await setVisibility(page, 'visible')
    await expect.poll(following).toBe(true)
    await expect.poll(() => desktop.callsOf('snapshot').length).toBe(reads + 1)
  })

  test('marks the conversation as read while it is on screen', async ({ pairedPage: page, desktop }) => {
    const call = await desktop.waitForCall('markRead')
    expect(call.args).toEqual([WORKSPACE_ID, 'c1'])
    await page.getByTestId('back-button').click()
    await expect(page.getByTestId('live-session')).toBeVisible()
  })
})
