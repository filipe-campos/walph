import { ASSISTANT_TEXT, WORKSPACE_ID } from './support/fakeDesktop'
import { expect, test } from './support/fixtures'
import { conversationPath } from './support/steps'

test.describe('workspace', () => {
  test.beforeEach(async ({ pairedPage: page }) => {
    await page.getByTestId('workspace-link').click()
    await expect(page.getByTestId('new-session')).toBeVisible()
  })

  test('lists the live sessions and the previous ones with the favorites first', async ({ pairedPage: page }) => {
    const live = page.getByTestId('live-session')
    await expect(live).toHaveCount(1)
    await expect(live).toHaveAttribute('data-conversation-id', 'c1')
    const previous = page.getByTestId('previous-session')
    await expect(previous).toHaveCount(2)
    await expect(previous.first()).toHaveAttribute('data-session-id', 'old1')
    await expect(previous.first()).toContainText('Refactor billing')
    await expect(previous.last()).toHaveAttribute('data-session-id', 'old2')
  })

  test('opens the live session', async ({ pairedPage: page, desktop }) => {
    await page.getByTestId('live-session').click()
    await expect(page).toHaveURL(conversationPath(desktop, 'c1'))
    await expect(page.locator('.claude-timeline')).toContainText(ASSISTANT_TEXT)
  })

  test('a new session opens a conversation on the desktop and shows it', async ({ pairedPage: page, desktop }) => {
    await page.getByTestId('new-session').click()
    const call = await desktop.waitForCall('open')
    expect(call.args).toEqual([WORKSPACE_ID, {}])
    await expect(page).toHaveURL(conversationPath(desktop, 'c2'))
  })

  test('a previous session is resumed on click', async ({ pairedPage: page, desktop }) => {
    await page.locator('[data-testid="previous-session"][data-session-id="old2"]').click()
    const call = await desktop.waitForCall('open')
    expect(call.args).toEqual([WORKSPACE_ID, { resume: 'old2' }])
    await expect(page).toHaveURL(conversationPath(desktop, 'c2'))
  })
})
