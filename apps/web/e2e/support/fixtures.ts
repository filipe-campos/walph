import { expect, test as base, type Page } from '@playwright/test'
import { FakeDesktop } from './fakeDesktop'
import { startRelay, type TestRelay } from './relay'

interface WorkerFixtures {
  relay: TestRelay
  desktop: FakeDesktop
}

interface TestFixtures {
  /** The fake desktop, back to its canned state and connected, before each test. */
  freshDesktop: undefined
  /** A page of a browser paired with the desktop, on the home screen. */
  pairedPage: Page
}

export const test = base.extend<TestFixtures, WorkerFixtures>({
  relay: [
    // Playwright needs the destructuring pattern to know the fixture has no dependencies.
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      const relay = await startRelay()
      await use(relay)
      await relay.stop()
    },
    { scope: 'worker' }
  ],
  desktop: [
    async ({ relay }, use) => {
      const desktop = await FakeDesktop.start(relay)
      await use(desktop)
      await desktop.stop()
    },
    { scope: 'worker' }
  ],

  baseURL: async ({ relay }, use) => use(relay.url),
  extraHTTPHeaders: async ({ relay }, use) => use({ 'x-forwarded-for': relay.nextClientAddress() }),

  freshDesktop: [
    async ({ desktop }, use) => {
      await desktop.reset()
      await use(undefined)
    },
    { auto: true }
  ],

  pairedPage: async ({ page, desktop }, use) => {
    const { url } = await desktop.pairingUrl()
    await page.goto(url)
    await page.getByTestId('pair-submit').click()
    await expect(page.getByTestId('desktop-status')).toHaveAttribute('data-online', 'true')
    await use(page)
  }
})

export { expect }
