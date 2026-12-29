import { DESKTOP_NAME, WORKSPACE_ID } from './support/fakeDesktop'
import { expect, test } from './support/fixtures'

test.describe('pairing', () => {
  test('the pairing url fills in the code and the device name', async ({ page, desktop }) => {
    const { code, url } = await desktop.pairingUrl()
    await page.goto(url)
    await expect(page.getByTestId('pair-code')).toBeVisible()
    await expect
      .poll(async () => (await page.getByTestId('pair-code').inputValue()).replace(/[\s-]/g, '').toUpperCase())
      .toBe(code.replace(/-/g, ''))
    await expect(page.getByTestId('pair-device')).not.toHaveValue('')
  })

  test('pairing lands on the home with the desktop and its workspace', async ({ pairedPage: page, desktop }) => {
    await expect(page).toHaveURL('/')
    const card = page.getByTestId('desktop')
    await expect(card).toHaveAttribute('data-desktop-id', desktop.desktopId)
    await expect(card).toContainText(DESKTOP_NAME)
    await expect(page.getByTestId('desktop-status')).toHaveAttribute('data-online', 'true')
    const link = page.getByTestId('workspace-link')
    await expect(link).toHaveAttribute('data-workspace-id', WORKSPACE_ID)
    await expect(link).toContainText('demo')
    await expect(link).toContainText('main')
  })

  test('stays paired after a reload', async ({ pairedPage: page }) => {
    await page.reload()
    await expect(page.getByTestId('desktop-status')).toHaveAttribute('data-online', 'true')
    await expect(page).toHaveURL('/')
  })

  test('a wrong code shows an error and keeps the pair screen', async ({ page }) => {
    await page.goto('/pair')
    await page.getByTestId('pair-code').fill('ZZZZ-ZZZZ')
    await page.getByTestId('pair-submit').click()
    await expect(page.getByTestId('pair-error')).toBeVisible()
    await expect(page).toHaveURL(/\/pair/)
  })

  test('an unpaired visit to the home redirects to the pair screen', async ({ page }) => {
    await page.goto('/')
    await expect(page).toHaveURL(/\/pair/)
    await expect(page.getByTestId('pair-code')).toBeVisible()
  })
})
