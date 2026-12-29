import type { Page } from '@playwright/test'
import { expect, test } from './support/fixtures'

const htmlTheme = (page: Page): Promise<string | undefined> =>
  page.evaluate(() => document.documentElement.dataset.theme)

test.describe('settings', () => {
  test.beforeEach(async ({ pairedPage: page }) => {
    await page.getByTestId('settings-link').click()
    await expect(page).toHaveURL(/\/settings$/)
    await expect(page.getByTestId('page-title')).toBeVisible()
  })

  test('the language follows the browser until another is picked, and the pick survives a reload', async ({
    pairedPage: page
  }) => {
    const title = page.getByTestId('page-title')
    await expect(title).toHaveText('Configurações')
    await page.getByTestId('language-en').click()
    await expect(title).toHaveText('Settings')
    await page.reload()
    await expect(title).toHaveText('Settings')
    await page.getByTestId('language-es').click()
    await expect(title).toHaveText('Configuración')
  })

  test('the theme is applied to the page and survives a reload', async ({ pairedPage: page }) => {
    await page.getByTestId('theme-light').click()
    await expect.poll(() => htmlTheme(page)).toBe('light')
    await page.reload()
    await expect(page.getByTestId('page-title')).toBeVisible()
    await expect.poll(() => htmlTheme(page)).toBe('light')
    await page.getByTestId('theme-dark').click()
    await expect.poll(() => htmlTheme(page)).not.toBe('light')
  })
})
