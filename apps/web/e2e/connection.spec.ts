import { WORKSPACE_ID } from './support/fakeDesktop'
import { expect, test } from './support/fixtures'

test.describe('connection', () => {
  test('a desktop that goes offline is shown offline and comes back', async ({ pairedPage: page, desktop }) => {
    const status = page.getByTestId('desktop-status')
    await desktop.disconnect()
    await expect(status).toHaveAttribute('data-online', 'false')
    await desktop.reconnect()
    await expect(status).toHaveAttribute('data-online', 'true')
    await expect(page.getByTestId('workspace-link')).toContainText('demo')
  })

  test('a workspace update pushed by the desktop shows without a reload', async ({ pairedPage: page, desktop }) => {
    const link = page.locator(`[data-testid="workspace-link"][data-workspace-id="${WORKSPACE_ID}"]`)
    await expect(link).toContainText('main')
    const workspace = desktop.state.workspaces[0]
    if (!workspace) throw new Error('the canned workspace is missing')
    workspace.branch = 'feature/login'
    desktop.emitWorkspaces()
    await expect(link).toContainText('feature/login')
  })
})
