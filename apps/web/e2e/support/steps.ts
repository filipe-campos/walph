import { expect, type Page } from '@playwright/test'
import { WORKSPACE_ID, type FakeDesktop } from './fakeDesktop'

export const conversationPath = (desktop: FakeDesktop, conversationId: string): string =>
  `/d/${encodeURIComponent(desktop.desktopId)}/w/${WORKSPACE_ID}/c/${conversationId}`

/** Home, then the workspace, then its live session `c1`. */
export async function openLiveConversation(page: Page, desktop: FakeDesktop): Promise<void> {
  await page.getByTestId('workspace-link').click()
  await page.getByTestId('live-session').first().click()
  await expect(page).toHaveURL(conversationPath(desktop, 'c1'))
  await expect(page.locator('.claude-timeline')).toBeVisible()
}
