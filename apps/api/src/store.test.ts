import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { FastifyBaseLogger } from 'fastify'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RelayStore, type DesktopRecord } from './store'
import { hashToken } from './tokens'

const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() } as unknown as FastifyBaseLogger

const desktop = (id: string, token: string): DesktopRecord => ({
  id,
  name: `Desktop ${id}`,
  tokenHash: hashToken(token),
  createdAt: 1,
  lastSeenAt: null,
  platform: null,
  appVersion: null
})

let dir: string

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'walph-store-'))
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('RelayStore', () => {
  it('starts empty and survives a reopen', async () => {
    const store = await RelayStore.open(dir, { log })
    expect(store.desktops.list()).toEqual([])
    store.desktops.add(desktop('a', 'token-a'))
    store.devices.add({
      id: 'd',
      name: 'Phone',
      tokenHash: hashToken('token-d'),
      createdAt: 2,
      lastSeenAt: 3,
      push: null
    })
    store.desktops.update('a', { platform: 'linux', lastSeenAt: 4 })
    await store.flush()

    const reopened = await RelayStore.open(dir, { log })
    expect(reopened.desktops.get('a')).toEqual({ ...desktop('a', 'token-a'), platform: 'linux', lastSeenAt: 4 })
    expect(reopened.devices.byToken('token-d')?.id).toBe('d')
    expect(reopened.devices.byToken('token-a')).toBeUndefined()
  })

  it('writes the changes after the debounce, without temporary files left behind', async () => {
    const store = await RelayStore.open(dir, { log, debounceMs: 5 })
    store.desktops.add(desktop('a', 'token-a'))
    store.desktops.add(desktop('b', 'token-b'))
    await vi.waitFor(async () => {
      const saved = JSON.parse(await readFile(join(dir, 'state.json'), 'utf8')) as { desktops: unknown[] }
      expect(saved.desktops).toHaveLength(2)
    })
    expect(await readdir(dir)).toEqual(['state.json'])
  })

  it('finds records by token and deletes them', async () => {
    const store = await RelayStore.open(dir, { log })
    store.desktops.add(desktop('a', 'token-a'))
    store.desktops.add(desktop('b', 'token-b'))
    expect(store.desktops.byToken('token-b')?.id).toBe('b')
    expect(store.desktops.byToken('token-c')).toBeUndefined()
    expect(store.desktops.delete('b')).toBe(true)
    expect(store.desktops.delete('b')).toBe(false)
    expect(store.desktops.byToken('token-b')).toBeUndefined()
    expect(store.desktops.update('b', { name: 'x' })).toBeUndefined()
  })

  it('moves a corrupt file aside and starts empty', async () => {
    await writeFile(join(dir, 'state.json'), '{ not json')
    const store = await RelayStore.open(dir, { log })
    expect(store.desktops.list()).toEqual([])
    expect(log.warn).toHaveBeenCalled()
    expect((await readdir(dir)).some((name) => name.startsWith('state.json.corrupt-'))).toBe(true)
  })

  it('skips invalid records', async () => {
    const valid = desktop('a', 'token-a')
    await writeFile(
      join(dir, 'state.json'),
      JSON.stringify({ version: 1, desktops: [valid, { id: 'b' }, 'junk'], devices: { not: 'a list' } })
    )
    const store = await RelayStore.open(dir, { log })
    expect(store.desktops.list()).toEqual([valid])
    expect(store.devices.list()).toEqual([])
  })
})
