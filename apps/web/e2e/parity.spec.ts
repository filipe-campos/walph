// What the phone can do besides reading and answering, as on the desktop panel: bypass mode, the MCP manager, signing
// in, rewinding, exporting, mentions, favorites and the editor context.
import { readFile } from 'node:fs/promises'
import { EXPORT_FILE, GOOD_CODE, LOGIN_URL, OAUTH_URL, USER_TEXT, WORKSPACE_ID } from './support/fakeDesktop'
import { expect, test } from './support/fixtures'
import { conversationPath, openLiveConversation } from './support/steps'

test.describe('parity with the desktop panel', () => {
  test.beforeEach(async ({ pairedPage: page, desktop }) => {
    // Nothing waits for an answer: the permission cards would only get in the way.
    desktop.state.conversations['c1']!.permissions = []
    // The pages the device opens (sign-in, OAuth) are not reachable from the test.
    await page.context().route('https://*.example/**', (route) => route.fulfill({ body: 'ok' }))
    await openLiveConversation(page, desktop)
  })

  test.describe('bypass mode', () => {
    test('is locked until the computer allows it, then sets it and keeps it on /clear', async ({
      pairedPage: page,
      desktop
    }) => {
      const chip = page.getByTestId('claude-mode-chip')
      await chip.click()
      await expect(page.locator('[data-mode="bypassPermissions"]')).toBeDisabled()
      await page.keyboard.press('Escape')

      desktop.state.workspaces[0]!.allowBypassPermissions = true
      desktop.emitWorkspaces()
      await chip.click()
      const bypass = page.locator('[data-mode="bypassPermissions"]')
      await expect(bypass).toBeEnabled()
      await bypass.click()
      const call = await desktop.waitForCall('setPermissionMode')
      expect(call.args).toEqual([WORKSPACE_ID, 'c1', 'bypassPermissions'])
      await expect(chip).toHaveAttribute('aria-label', /Bypass/)

      await page.getByTestId('claude-input').fill('/clear')
      await page.getByTestId('claude-send').click()
      const open = await desktop.waitForCall('open')
      expect(open.args[1]).toMatchObject({ permissionMode: 'bypassPermissions' })
      await expect(page).toHaveURL(conversationPath(desktop, 'c2'))
    })
  })

  test('/mcp lists the servers, toggles one and signs one in with the page opened on this device', async ({
    pairedPage: page,
    desktop
  }) => {
    await page.getByTestId('claude-input').fill('/mcp')
    await page.getByTestId('claude-send').click()
    const modal = page.getByTestId('claude-mcp-modal')
    await expect(modal).toBeVisible()
    await expect(page.getByTestId('mcp-status-git')).toHaveText('Conectado')
    await expect(page.getByTestId('mcp-status-docs')).toHaveText('Requer autenticação')

    await page.getByTestId('mcp-toggle-git').click()
    const toggle = await desktop.waitForCall('mcpToggle')
    expect(toggle.args).toEqual([WORKSPACE_ID, 'c1', 'git', false])
    await expect(page.getByTestId('mcp-status-git')).toHaveText('Desativado')

    await page.getByTestId('mcp-authenticate-docs').click()
    await expect(page.getByTestId('mcp-auth-url-docs')).toHaveValue(OAUTH_URL)
    const popup = page.waitForEvent('popup')
    await page.getByTestId('mcp-auth-open-docs').click()
    expect((await popup).url()).toBe(OAUTH_URL)
    await page.getByTestId('mcp-callback-input-docs').fill('http://localhost:3118/cb?code=1')
    await page.getByTestId('mcp-callback-submit-docs').click()
    const callback = await desktop.waitForCall('mcpSubmitCallback')
    expect(callback.args).toEqual([WORKSPACE_ID, 'c1', 'docs', 'http://localhost:3118/cb?code=1'])
    await expect(page.getByTestId('mcp-status-docs')).toHaveText('Conectado')
  })

  test('adds and removes an MCP server', async ({ pairedPage: page, desktop }) => {
    await page.getByRole('button', { name: 'Ações da sessão' }).click()
    await page.getByRole('menuitem', { name: 'Servidores MCP' }).click()
    await page.getByTestId('mcp-add').click()
    await page.getByTestId('mcp-form-name').fill('fetch')
    await page.getByTestId('mcp-form-command').fill('npx fetch-mcp')
    await page.getByTestId('mcp-form-submit').click()
    const add = await desktop.waitForCall('mcpAdd')
    expect(add.args[2]).toMatchObject({ name: 'fetch', transport: 'stdio', scope: 'local' })
    await expect(page.locator('[data-mcp-server="fetch"]')).toBeVisible()
    await page.getByTestId('mcp-remove-fetch').click()
    await page.getByTestId('mcp-remove-confirm-fetch').click()
    await desktop.waitForCall('mcpRemove', (args) => args[2] === 'fetch')
    await expect(page.locator('[data-mcp-server="fetch"]')).toHaveCount(0)
  })

  test('signs in to Claude: opens the page, takes the pasted code and confirms the account', async ({
    pairedPage: page,
    desktop
  }) => {
    await page.getByRole('button', { name: 'Ações da sessão' }).click()
    await page.getByRole('menuitem', { name: 'Entrar na conta' }).click()
    await page.getByTestId('login-start').click()
    const start = await desktop.waitForCall('loginStart')
    expect(start.args).toEqual([WORKSPACE_ID, { method: 'claudeai' }])
    const popup = page.waitForEvent('popup')
    await page.getByTestId('login-open').click()
    expect((await popup).url()).toBe(LOGIN_URL)

    await page.getByTestId('login-code').fill('wrong')
    await page.getByTestId('login-submit').click()
    await expect(page.getByTestId('login-error')).toHaveText('Invalid code')
    await page.getByTestId('login-code').fill(GOOD_CODE)
    await page.getByTestId('login-submit').click()
    const submit = await desktop.waitForCall('loginSubmitCode', (args) => args[2] === GOOD_CODE)
    expect(submit.args).toEqual([WORKSPACE_ID, 'login-1', GOOD_CODE])
    await expect(page.getByTestId('login-done')).toContainText('dev@example.com')
    await page.getByTestId('login-close').click()
    await expect(page.getByTestId('login-sheet')).toHaveCount(0)
  })

  test('/logout asks first and then signs out on the computer', async ({ pairedPage: page, desktop }) => {
    await page.getByTestId('claude-input').fill('/logout')
    await page.getByTestId('claude-send').click()
    await expect(page.getByTestId('confirm-modal')).toBeVisible()
    expect(desktop.callsOf('logout')).toHaveLength(0)
    await page.getByTestId('confirm-action').click()
    await desktop.waitForCall('logout')
  })

  test('rewinds from a user message, hands the text back to the box and drops the later messages', async ({
    pairedPage: page,
    desktop
  }) => {
    const message = page.locator('.claude-user', { hasText: USER_TEXT })
    await message.hover()
    await message.getByRole('button', { name: /Voltar/ }).click()
    await message.getByRole('button', { name: /código e conversa/i }).click()
    const call = await desktop.waitForCall('rewind')
    expect(call.args).toEqual([WORKSPACE_ID, 'c1', 'm1', { code: true, conversation: true }])
    await expect(page.locator('.claude-timeline')).not.toContainText('I will look at the auth module.')
    await expect(page.getByTestId('claude-input')).toHaveValue(USER_TEXT)
  })

  test('exports the conversation as a Markdown download', async ({ pairedPage: page, desktop }) => {
    await page.getByRole('button', { name: 'Ações da sessão' }).click()
    const download = page.waitForEvent('download')
    await page.getByRole('menuitem', { name: 'Exportar conversa (.md)' }).click()
    const file = await download
    expect(file.suggestedFilename()).toBe(EXPORT_FILE.fileName)
    expect(await readFile((await file.path()) ?? '', 'utf8')).toBe(EXPORT_FILE.markdown)
    expect(desktop.callsOf('exportMarkdown')).toHaveLength(1)
  })

  test('duplicates the session into a new one', async ({ pairedPage: page, desktop }) => {
    await page.getByRole('button', { name: 'Ações da sessão' }).click()
    await page.getByRole('menuitem', { name: 'Duplicar' }).click()
    await desktop.waitForCall('fork')
    const open = await desktop.waitForCall('open')
    expect(open.args[1]).toMatchObject({ resume: 'forked-session', permissionMode: 'default' })
    await expect(page).toHaveURL(conversationPath(desktop, 'c2'))
  })

  test('a mention picked from the @ menu is sent as an attachment of the workspace', async ({
    pairedPage: page,
    desktop
  }) => {
    const input = page.getByTestId('claude-input')
    await input.fill('explain @auth')
    await expect(page.getByTestId('claude-mention-menu')).toContainText('auth.ts')
    await page.getByTestId('claude-mention-menu').getByRole('option').first().click()
    await expect(page.locator('[data-testid="claude-attachments"] [data-kind="file"]')).toHaveAttribute(
      'data-name',
      'auth.ts'
    )
    await input.fill('explain it')
    await page.getByTestId('claude-send').click()
    const call = await desktop.waitForCall('send')
    expect(call.args).toEqual([
      WORKSPACE_ID,
      'c1',
      { text: 'explain it', images: [], attachments: [{ path: 'src/auth.ts' }] }
    ])
    expect(desktop.callsOf('projectFiles')).toHaveLength(1)
  })

  test('the editor context of the computer goes with the message only when it is turned on', async ({
    pairedPage: page,
    desktop
  }) => {
    const input = page.getByTestId('claude-input')
    await input.fill('first')
    await page.getByTestId('claude-send').click()
    await desktop.waitForCall('send', (args) => (args[2] as { text: string }).text === 'first')
    await page.locator('.web-context-toggle').click()
    await expect(page.locator('.web-context-toggle')).toHaveAttribute('aria-pressed', 'true')
    await input.fill('second')
    await page.getByTestId('claude-send').click()
    const second = await desktop.waitForCall('send', (args) => (args[2] as { text: string }).text === 'second')
    expect(second.args[2]).toEqual({ text: 'second', images: [], autoContext: true })
    expect((desktop.callsOf('send')[0]?.args[2] as object) ?? {}).not.toHaveProperty('autoContext')
  })

  test('recalls the messages sent with the arrow keys and keeps the draft after a reload', async ({
    pairedPage: page
  }) => {
    const input = page.getByTestId('claude-input')
    await input.fill('remember me')
    await page.getByTestId('claude-send').click()
    await expect(input).toHaveValue('')
    await input.press('ArrowUp')
    await expect(input).toHaveValue('remember me')
    await input.fill('half written')
    await page.reload()
    await expect(page.getByTestId('claude-input')).toHaveValue('half written')
  })

  test('edits the favorite commands: pin, move and remove, saved on the computer', async ({
    pairedPage: page,
    desktop
  }) => {
    const strip = page.getByTestId('claude-favorite-commands')
    await expect(strip.locator('[data-favorite-command="review"]')).toBeVisible()
    await page.getByTestId('claude-favorite-add').click()
    await page.locator('.claude-favpop [data-command="compact"]').click()
    await page.locator('.claude-favpop [data-icon="rocket"]').click()
    await page.getByRole('button', { name: 'Adicionar', exact: true }).click()
    const added = await desktop.waitForCall('setFavoriteCommands')
    expect(added.args).toEqual([
      WORKSPACE_ID,
      [
        { name: 'review', icon: 'bolt' },
        { name: 'compact', icon: 'rocket' }
      ]
    ])
    await expect(strip.locator('[data-favorite-command="compact"]')).toBeVisible()

    await page.getByTestId('favorites-edit').click()
    await page.getByTestId('favorite-earlier-compact').click()
    await expect.poll(() => desktop.state.favoriteCommands.map((f) => f.name)).toEqual(['compact', 'review'])
    await page.getByTestId('favorite-remove-review').click()
    await expect.poll(() => desktop.state.favoriteCommands.map((f) => f.name)).toEqual(['compact'])
    await page.getByTestId('favorites-edit').click()
    await expect(strip.locator('[data-favorite-command]')).toHaveCount(1)
  })

  test('an authentication error offers the sign-in right on the conversation', async ({
    pairedPage: page,
    desktop
  }) => {
    desktop.emitClaude(WORKSPACE_ID, { type: 'error', id: 'c1', error: { code: 'auth', message: 'Not logged in' } })
    await page.getByTestId('banner-login').click()
    await expect(page.getByTestId('login-sheet')).toBeVisible()
  })

  test('browses the previous sessions with a search and resumes one', async ({ pairedPage: page, desktop }) => {
    await page.getByRole('button', { name: 'Ações da sessão' }).click()
    await page.getByRole('menuitem', { name: 'Conversas anteriores' }).click()
    await expect(page.locator('.claude-history-item')).toHaveCount(2)
    await page.getByTestId('history-search').fill('csv')
    await expect(page.locator('.claude-history-item')).toHaveCount(1)
    await page.locator('[data-session-id="old2"]').click()
    const open = await desktop.waitForCall('open')
    expect(open.args).toEqual([WORKSPACE_ID, { resume: 'old2' }])
    await expect(page).toHaveURL(conversationPath(desktop, 'c2'))
  })
})
