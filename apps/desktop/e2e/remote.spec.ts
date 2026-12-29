import { spawn, type ChildProcess } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { join, resolve } from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import { expect, makeTmpDir, removeDir, startClaude, test } from './fixtures'
import { git, pageOfRoot, sendCommand, waitActivePage, waitPageOfRoot, type WalphGlobals } from './helpers'

// Remote access end to end: the real relay (apps/api, run from source), the desktop with the fake Claude SDK, and a
// device played by a plain WebSocket client with the device cookie, as the web app would be.

type Frame = Record<string, unknown>

const REPO_ROOT = resolve(__dirname, '../../..')
const TOKEN = 'e2e-registration-token-0123456789'

let relay: ChildProcess | null = null
let relayUrl = ''
let dataDir = ''

function freePort(): Promise<number> {
  return new Promise((done, fail) => {
    const server = createServer()
    server.once('error', fail)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      server.close(() => done(typeof address === 'object' && address ? address.port : 0))
    })
  })
}

test.beforeAll(async () => {
  const port = await freePort()
  relayUrl = `http://127.0.0.1:${port}`
  dataDir = makeTmpDir('walph-relay-')
  relay = spawn(
    join(REPO_ROOT, 'node_modules/.bin/tsx'),
    ['--tsconfig', 'apps/api/tsconfig.src.json', 'apps/api/src/main.ts'],
    {
      cwd: REPO_ROOT,
      env: {
        ...process.env,
        PORT: String(port),
        HOST: '127.0.0.1',
        PUBLIC_URL: relayUrl,
        REGISTRATION_TOKEN: TOKEN,
        DATA_DIR: dataDir,
        LOG_LEVEL: 'warn'
      },
      stdio: 'inherit'
    }
  )
  await expect
    .poll(
      () =>
        fetch(`${relayUrl}/healthz`).then(
          (r) => r.ok,
          () => false
        ),
      { timeout: 30_000 }
    )
    .toBe(true)
})

test.afterAll(async () => {
  const child = relay
  if (child && child.exitCode === null) {
    const exited = new Promise((done) => child.once('exit', done))
    child.kill('SIGTERM')
    await exited
  }
  removeDir(dataDir)
})

/** The device side: a WebSocket that queues frames until the test asks for the one it expects. */
class Device {
  private readonly frames: Frame[] = []
  private waiters: Array<{ match: (f: Frame) => boolean; done: (f: Frame) => void }> = []
  private nextId = 0

  private constructor(private readonly socket: WebSocket) {
    socket.addEventListener('message', (message) => {
      const frame = JSON.parse(String(message.data)) as Frame
      const waiter = this.waiters.find((w) => w.match(frame))
      if (waiter) {
        this.waiters = this.waiters.filter((w) => w !== waiter)
        waiter.done(frame)
      } else this.frames.push(frame)
    })
  }

  static async connect(cookie: string): Promise<Device> {
    // Node's WebSocket (undici) takes handshake headers, which a browser sends by itself.
    const init = { headers: { Cookie: cookie, Origin: relayUrl } }
    const socket = new WebSocket(`${relayUrl.replace('http', 'ws')}/ws/web`, init as unknown as string[])
    await new Promise((done, fail) => {
      socket.addEventListener('open', done, { once: true })
      socket.addEventListener('error', fail, { once: true })
    })
    return new Device(socket)
  }

  next(match: (f: Frame) => boolean, timeout = 20_000): Promise<Frame> {
    const queued = this.frames.find(match)
    if (queued) {
      this.frames.splice(this.frames.indexOf(queued), 1)
      return Promise.resolve(queued)
    }
    return new Promise((done, fail) => {
      const timer = setTimeout(
        () =>
          fail(new Error(`frame not received in time: ${match.toString()}\nreceived: ${JSON.stringify(this.frames)}`)),
        timeout
      )
      this.waiters.push({
        match,
        done: (frame) => {
          clearTimeout(timer)
          done(frame)
        }
      })
    })
  }

  claudeEvent(type: string): Promise<Record<string, unknown>> {
    return this.next((f) => {
      const event = f.event as Frame | undefined
      return f.t === 'event' && event?.type === 'claude' && (event.event as Frame).type === type
    }).then((f) => (f.event as Frame).event as Record<string, unknown>)
  }

  async rpc(desktopId: string, method: string, ...args: unknown[]): Promise<Frame> {
    const rpcId = `r${++this.nextId}`
    this.socket.send(JSON.stringify({ t: 'rpc', rpcId, desktopId, method, args }))
    return this.next((f) => f.t === 'result' && f.rpcId === rpcId, 60_000)
  }

  send(frame: Frame): void {
    this.socket.send(JSON.stringify(frame))
  }

  close(): void {
    this.socket.close()
  }
}

async function registerAndPair(app: ElectronApplication, page: Page): Promise<string> {
  await sendCommand(app, page, 'remote.manage')
  const modal = page.getByTestId('remote-access-modal')
  await expect(modal.getByTestId('remote-state')).toHaveText('Não registrado')
  await modal.getByTestId('remote-token').fill(TOKEN)
  await modal.getByRole('button', { name: 'Registrar' }).click()
  await expect(modal.getByTestId('remote-state')).toHaveText('Conectado')
  await modal.getByTestId('remote-pair').click()
  const code = (await modal.getByTestId('remote-code').textContent()) ?? ''
  expect(code).toMatch(/^[0-9A-Z]{4}-[0-9A-Z]{4}$/)
  const redeemed = await fetch(`${relayUrl}/api/pairings/redeem`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: relayUrl },
    body: JSON.stringify({ code, deviceName: 'Celular de teste' })
  })
  expect(redeemed.status).toBe(200)
  const cookie = (redeemed.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
  expect(cookie).toContain('walph_device=')
  await modal.getByRole('button', { name: 'Atualizar' }).click()
  await expect(modal.getByTestId('remote-devices')).toContainText('Celular de teste')
  return cookie
}

test('a paired device opens a session, sends a prompt and approves the permission on the desktop', async ({
  launch
}) => {
  const tmp = makeTmpDir()
  const repo = join(tmp, 'remoto')
  mkdirSync(repo, { recursive: true })
  writeFileSync(join(repo, 'a.txt'), 'a\n')
  git(repo, 'init', '-q', '-b', 'main')
  git(repo, 'add', '.')
  git(repo, 'commit', '-q', '-m', 'initial')
  const { app, page } = await startClaude(launch, {
    folder: repo,
    script: {
      turns: [
        [
          { assistant: 'Vou listar os arquivos.' },
          { permission: { toolName: 'Bash', input: { command: 'ls' } } },
          { assistant: 'Pronto, listei.' }
        ]
      ]
    },
    settings: { 'remote.enabled': true, 'remote.serverUrl': relayUrl, 'claude.allowBypassPermissions': true },
    env: { WALPH_REMOTE_PLAIN_CREDENTIALS: '1' }
  })

  const cookie = await registerAndPair(app, page)
  await page.keyboard.press('Escape')

  const device = await Device.connect(cookie)
  const hello = await device.next((f) => f.t === 'hello')
  const desktop = (hello.desktops as Frame[]).find((d) => d.online)
  expect(desktop).toMatchObject({ online: true })
  const desktopId = String(desktop?.id)

  const listed = await device.rpc(desktopId, 'workspaces')
  const workspace = (listed.value as Frame[]).find((w) => w.root === repo) as Frame
  expect(workspace).toMatchObject({ name: 'remoto', live: true, allowBypassPermissions: true })
  const workspaceId = String(workspace.id)

  const opened = await device.rpc(desktopId, 'open', workspaceId, {})
  expect(opened.ok).toBe(true)
  const conversationId = String((opened.value as Frame).conversationId)
  device.send({ t: 'subscribe', desktopId, workspaceId, conversationId })

  const snapshot = await device.rpc(desktopId, 'snapshot', workspaceId, conversationId)
  expect(snapshot).toMatchObject({ ok: true, value: { hasMore: false } })

  // The device has the panel's controls, with the window's own gates.
  const bypass = await device.rpc(desktopId, 'setPermissionMode', workspaceId, conversationId, 'bypassPermissions')
  expect(bypass).toMatchObject({ ok: true })
  await device.claudeEvent('permissionMode')
  expect(await device.rpc(desktopId, 'setPermissionMode', workspaceId, conversationId, 'default')).toMatchObject({
    ok: true
  })
  const files = await device.rpc(desktopId, 'projectFiles', workspaceId)
  expect(files).toMatchObject({ ok: true, value: { files: ['a.txt'], truncated: false } })
  const outside = await device.rpc(desktopId, 'send', workspaceId, conversationId, {
    text: 'leia',
    images: [],
    attachments: [{ path: '../fora.txt' }]
  })
  expect(outside.ok).toBe(false)

  const sent = await device.rpc(desktopId, 'send', workspaceId, conversationId, {
    text: 'liste tudo',
    images: [],
    attachments: [{ path: 'a.txt' }]
  })
  expect(sent.ok).toBe(true)
  const prompts = await app.evaluate(
    () =>
      (globalThis as unknown as { __walphFakeClaudeCalls?: Array<{ type: string; content: unknown }> })
        .__walphFakeClaudeCalls ?? []
  )
  expect(JSON.stringify(prompts.filter((c) => c.type === 'user').map((c) => c.content))).toContain('a.txt')
  const permission = await device.claudeEvent('permission')
  const request = permission.request as Frame
  expect(request).toMatchObject({ kind: 'tool', toolName: 'Bash' })

  // The desktop shows the same card while the device decides.
  await sendCommand(app, page, 'claude.focus')
  await expect(page.locator('.claude-tab[role=tab]')).toHaveCount(1)
  const card = page.locator('.claude-card').first()
  await expect(card).toBeVisible()

  const answered = await device.rpc(desktopId, 'respond', workspaceId, conversationId, request.requestId, {
    behavior: 'allow'
  })
  expect(answered).toMatchObject({ ok: true, value: true })
  await device.claudeEvent('permissionResolved')
  await expect(card).toBeHidden()
  await expect(page.locator('.claude-panel')).toContainText('Pronto, listei.')

  const after = await device.rpc(desktopId, 'workspaces')
  const summary = (after.value as Frame[]).find((w) => w.id === workspaceId) as Frame
  expect((summary.conversations as Frame[])[0]).toMatchObject({ id: conversationId, pending: 0 })

  const exported = await device.rpc(desktopId, 'exportMarkdown', workspaceId, conversationId)
  expect((exported.value as Frame).markdown).toContain('Pronto, listei.')

  // Favorites saved by the device show up in the window right away.
  const favorites = await device.rpc(desktopId, 'setFavoriteCommands', workspaceId, [{ name: 'review', icon: 'star' }])
  expect(favorites).toMatchObject({ ok: true, value: [{ name: 'review', icon: 'star' }] })
  await expect(
    page.locator('[data-testid=claude-favorite-commands]:visible [data-favorite-command=review]')
  ).toBeVisible()

  device.close()
  removeDir(tmp)
})

test('a device opens a session in a dormant workspace without changing what the window shows', async ({
  launch,
  makeRepo
}) => {
  const active = makeRepo({ 'a.txt': 'a\n' }, 'ativo')
  const dormant = makeRepo({ 'b.txt': 'b\n' }, 'dormente')
  const { app } = await launch({
    folders: [dormant],
    settings: { 'workspaces.maxLiveViews': 1, 'remote.enabled': true, 'remote.serverUrl': relayUrl },
    claudeScript: { turns: [[{ assistant: 'Olá do workspace dormente.' }]] },
    env: { WALPH_REMOTE_PLAIN_CREDENTIALS: '1' }
  })
  const first = await waitPageOfRoot(app, dormant)
  await first.evaluate((root) => (globalThis as unknown as WalphGlobals).api.workspaces.add(root), active)
  await waitPageOfRoot(app, active)
  // Only one live view: the first workspace hibernated.
  await expect.poll(async () => (await pageOfRoot(app, dormant)) === null).toBe(true)
  const page = await waitActivePage(app)

  const cookie = await registerAndPair(app, page)
  await page.keyboard.press('Escape')
  const device = await Device.connect(cookie)
  // Every desktop of the relay belongs to the same owner: the one of the earlier test is listed too, offline.
  const desktops = (await device.next((f) => f.t === 'hello')).desktops as Frame[]
  const desktopId = String(desktops.find((d) => d.online)?.id)
  const listed = (await device.rpc(desktopId, 'workspaces')).value as Frame[]
  const target = listed.find((w) => w.root === dormant) as Frame
  expect(target).toMatchObject({ live: false })

  const opened = await device.rpc(desktopId, 'open', target.id, {})
  expect(opened).toMatchObject({ ok: true })
  const conversationId = String((opened.value as Frame).conversationId)
  device.send({ t: 'subscribe', desktopId, workspaceId: target.id, conversationId })
  await device.rpc(desktopId, 'snapshot', target.id, conversationId)
  expect((await device.rpc(desktopId, 'send', target.id, conversationId, { text: 'oi', images: [] })).ok).toBe(true)
  // The echo of the prompt comes first, then the answer.
  const texts: string[] = []
  for (let i = 0; i < 3 && !texts.join(' ').includes('Olá do workspace dormente.'); i++)
    texts.push(JSON.stringify(await device.claudeEvent('message')))
  expect(texts.join(' ')).toContain('Olá do workspace dormente.')

  // The window still shows the workspace the user had on screen.
  expect(await waitActivePage(app)).toBe(await pageOfRoot(app, active))
  device.close()
})
