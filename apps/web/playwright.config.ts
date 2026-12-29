import { defineConfig, devices } from '@playwright/test'

// The specs drive the web app already built in dist/ (the test:e2e script builds first) through the real relay and a
// fake desktop, both started in process by the fixtures (e2e/support).
export default defineConfig({
  testDir: './e2e',
  // The specs import the relay sources: `@shared/*` resolves through this project.
  tsconfig: './tsconfig.node.json',
  timeout: 30_000,
  expect: { timeout: 10_000 },
  // One relay and one fake desktop per run, shared by the tests in order.
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: 'list',
  use: {
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    locale: 'pt-BR',
    // The offline cache would hide what the relay and the fake desktop serve.
    serviceWorkers: 'block',
    // A Chromium already on the machine, when it is not the revision this Playwright version downloads.
    ...(process.env.WALPH_E2E_CHROMIUM && { launchOptions: { executablePath: process.env.WALPH_E2E_CHROMIUM } })
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }]
})
