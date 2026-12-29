import { act } from 'react'
import type { ClaudeMcpAuthResult, ClaudeMcpServer, ClaudeMcpStatus } from '@shared/types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { deferred } from '../../test/deferred'
import { unmountAll } from '../../test/dom'
import { renderHook } from '../../test/renderHook'
import type { McpHost } from './mcpHost'
import { useMcpServers } from './useMcpServers'

type Calls = { [K in keyof McpHost]-?: ReturnType<typeof vi.fn<NonNullable<McpHost[K]>>> }

function fakeHost(): { host: McpHost; calls: Calls } {
  const calls: Calls = {
    status: vi.fn<McpHost['status']>(),
    toggle: vi.fn<McpHost['toggle']>(),
    reconnect: vi.fn<McpHost['reconnect']>(),
    authenticate: vi.fn<McpHost['authenticate']>(),
    submitCallback: vi.fn<McpHost['submitCallback']>(),
    clearAuth: vi.fn<McpHost['clearAuth']>(),
    add: vi.fn<McpHost['add']>(),
    remove: vi.fn<McpHost['remove']>(),
    openUrl: vi.fn<NonNullable<McpHost['openUrl']>>()
  }
  return { host: calls, calls }
}

const server = (name: string, status: ClaudeMcpStatus = 'connected', scope = 'user'): ClaudeMcpServer => ({
  name,
  status,
  scope,
  editable: true,
  tools: []
})

let fake = fakeHost()
const setup = (active = true) => renderHook(useMcpServers, { host: fake.host, active })
const flush = async (ms = 0): Promise<void> => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  fake = fakeHost()
  fake.calls.status.mockResolvedValue([server('a')])
})

afterEach(() => {
  unmountAll()
  vi.useRealTimers()
})

describe('initial load', () => {
  it('lists the conversation servers', async () => {
    const hook = setup()
    expect(hook.current.servers).toBeNull()
    await flush()
    expect(fake.calls.status).toHaveBeenCalledExactlyOnceWith()
    expect(hook.current.servers).toEqual([server('a')])
    expect(hook.current.loadFailed).toBe(false)
  })

  it('a failed load marks the error and "Tentar de novo" loads', async () => {
    fake.calls.status.mockResolvedValueOnce(null)
    const hook = setup()
    await flush()
    expect(hook.current.loadFailed).toBe(true)
    expect(hook.current.servers).toBeNull()

    act(() => hook.current.retry())
    expect(hook.current.loadFailed).toBe(false)
    await flush()
    expect(hook.current.servers).toEqual([server('a')])
  })

  it('switching to another host reloads the list', async () => {
    const hook = setup()
    await flush()
    const other = fakeHost()
    other.calls.status.mockResolvedValue([server('b')])
    hook.rerender({ host: other.host, active: true })
    await flush()
    expect(other.calls.status).toHaveBeenCalledTimes(1)
    expect(hook.current.servers).toEqual([server('b')])
  })

  it('an old load response does not overwrite a newer action', async () => {
    const slow = deferred<ClaudeMcpServer[]>()
    fake.calls.status.mockReturnValueOnce(slow.promise)
    fake.calls.reconnect.mockResolvedValue([server('a', 'pending')])
    const hook = setup()
    act(() => hook.current.actions.reconnect(server('a')))
    await flush()
    expect(hook.current.servers).toEqual([server('a', 'pending')])
    slow.resolve([server('old')])
    await flush()
    expect(hook.current.servers).toEqual([server('a', 'pending')])
  })

  it('a response arriving after unmount does not write to the hook', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const slow = deferred<ClaudeMcpServer[] | null>()
    fake.calls.status.mockReturnValueOnce(slow.promise)
    setup()
    unmountAll()
    slow.resolve(null)
    await flush()
    expect(error).not.toHaveBeenCalled()
  })
})

describe('polling', () => {
  it('while a server is connecting it polls every 2 s silently and stops when it settles', async () => {
    fake.calls.status.mockResolvedValue([server('a', 'pending')])
    const hook = setup()
    await flush()
    fake.calls.status.mockClear()
    await flush(2000)
    expect(fake.calls.status).toHaveBeenCalledExactlyOnceWith(true)
    fake.calls.status.mockResolvedValue([server('a', 'connected')])
    await flush(2000)
    expect(hook.current.servers).toEqual([server('a')])
    fake.calls.status.mockClear()
    await flush(10_000)
    expect(fake.calls.status).not.toHaveBeenCalled()
  })

  it('without a pending server or authentication it does not poll', async () => {
    setup()
    await flush()
    fake.calls.status.mockClear()
    await flush(10_000)
    expect(fake.calls.status).not.toHaveBeenCalled()
  })

  it('a hidden view does not poll', async () => {
    fake.calls.status.mockResolvedValue([server('a', 'pending')])
    const hook = setup(false)
    await flush()
    fake.calls.status.mockClear()
    await flush(6000)
    expect(fake.calls.status).not.toHaveBeenCalled()
    hook.rerender({ host: fake.host, active: true })
    await flush(2000)
    expect(fake.calls.status).toHaveBeenCalledTimes(1)
  })

  it('does not stack polls: waits for the previous one to finish', async () => {
    fake.calls.status.mockResolvedValue([server('a', 'pending')])
    setup()
    await flush()
    const slow = deferred<ClaudeMcpServer[]>()
    fake.calls.status.mockClear()
    fake.calls.status.mockReturnValue(slow.promise)
    await flush(8000)
    expect(fake.calls.status).toHaveBeenCalledTimes(1)
    slow.resolve([server('a', 'pending')])
    await flush(2000)
    expect(fake.calls.status).toHaveBeenCalledTimes(2)
  })

  it('three polling failures in a row give up and show the error', async () => {
    fake.calls.status.mockResolvedValueOnce([server('a', 'pending')])
    const hook = setup()
    await flush()
    fake.calls.status.mockResolvedValue(null)
    await flush(4000)
    expect(hook.current.loadFailed).toBe(false)
    await flush(2000)
    expect(hook.current.loadFailed).toBe(true)
    fake.calls.status.mockClear()
    await flush(10_000)
    expect(fake.calls.status).not.toHaveBeenCalled()
  })

  it('a success in between resets the failure count', async () => {
    fake.calls.status.mockResolvedValueOnce([server('a', 'pending')])
    const hook = setup()
    await flush()
    fake.calls.status.mockResolvedValueOnce(null).mockResolvedValueOnce(null)
    fake.calls.status.mockResolvedValueOnce([server('a', 'pending')])
    fake.calls.status.mockResolvedValue(null)
    await flush(8000)
    expect(hook.current.loadFailed).toBe(false)
    await flush(4000)
    expect(hook.current.loadFailed).toBe(true)
  })
})

describe('per-server actions', () => {
  it('toggle enables a disabled server and disables an active one, applying the new list', async () => {
    fake.calls.toggle.mockResolvedValue([server('a', 'disabled')])
    const hook = setup()
    await flush()
    act(() => hook.current.actions.toggle(server('a')))
    await flush()
    expect(fake.calls.toggle).toHaveBeenLastCalledWith('a', false)
    expect(hook.current.servers).toEqual([server('a', 'disabled')])

    fake.calls.toggle.mockResolvedValue([server('a')])
    act(() => hook.current.actions.toggle(server('a', 'disabled')))
    await flush()
    expect(fake.calls.toggle).toHaveBeenLastCalledWith('a', true)
  })

  it('marks the server busy during the call and ignores a second click', async () => {
    const pending = deferred<ClaudeMcpServer[]>()
    fake.calls.reconnect.mockReturnValue(pending.promise)
    const hook = setup()
    await flush()
    act(() => hook.current.actions.reconnect(server('a')))
    act(() => hook.current.actions.reconnect(server('a')))
    expect(hook.current.busy.has('user:a')).toBe(true)
    await flush()
    expect(fake.calls.reconnect).toHaveBeenCalledTimes(1)
    pending.resolve([server('a')])
    await flush()
    expect(hook.current.busy.size).toBe(0)
  })

  it('the same name in another scope has its own busy state', async () => {
    fake.calls.reconnect.mockReturnValue(new Promise(() => {}))
    const hook = setup()
    await flush()
    act(() => hook.current.actions.reconnect(server('a', 'failed', 'project')))
    act(() => hook.current.actions.reconnect(server('a', 'failed', 'user')))
    await flush()
    expect(fake.calls.reconnect).toHaveBeenCalledTimes(2)
    expect([...hook.current.busy].sort()).toEqual(['project:a', 'user:a'])
  })

  it('a failing action frees the row and silently reloads the list', async () => {
    fake.calls.clearAuth.mockResolvedValue(null)
    const hook = setup()
    await flush()
    fake.calls.status.mockClear()
    fake.calls.status.mockResolvedValue([server('a', 'failed')])
    act(() => hook.current.actions.logout(server('a')))
    await flush()
    expect(fake.calls.status).toHaveBeenCalledExactlyOnceWith(true)
    expect(hook.current.busy.size).toBe(0)
    expect(hook.current.servers).toEqual([server('a', 'failed')])
  })

  it('submitCallback delivers the URL and returns a promise that resolves with the applied list', async () => {
    fake.calls.submitCallback.mockResolvedValue([server('a')])
    const hook = setup()
    await flush()
    let done = false
    act(() => {
      void hook.current.actions
        .submitCallback(server('a', 'needs-auth'), 'http://localhost/cb?code=1')
        .then(() => (done = true))
    })
    await flush()
    expect(fake.calls.submitCallback).toHaveBeenCalledWith('a', 'http://localhost/cb?code=1')
    expect(done).toBe(true)
  })

  it('remove uses the server scope and resolves true with the modal open', async () => {
    fake.calls.remove.mockResolvedValue([])
    const hook = setup()
    await flush()
    let result: boolean | null = null
    act(() => {
      void hook.current.actions.remove(server('a', 'connected', 'project')).then((r) => (result = r))
    })
    await flush()
    expect(fake.calls.remove).toHaveBeenCalledWith('a', 'project')
    expect(result).toBe(true)
    expect(hook.current.servers).toEqual([])
  })

  it('remove resolves false if the modal closed midway', async () => {
    const pending = deferred<ClaudeMcpServer[]>()
    fake.calls.remove.mockReturnValue(pending.promise)
    const hook = setup()
    await flush()
    let result: boolean | null = null
    act(() => {
      void hook.current.actions.remove(server('a')).then((r) => (result = r))
    })
    unmountAll()
    pending.resolve([])
    await flush()
    expect(result).toBe(false)
  })

  it('the actions keep the same identity between renders', async () => {
    const hook = setup()
    await flush()
    const before = hook.current.actions
    fake.calls.reconnect.mockResolvedValue([server('a')])
    act(() => before.reconnect(server('a')))
    await flush()
    expect(hook.current.actions).toBe(before)
  })

  it('applyExternal applies the list of a just-added server', async () => {
    const hook = setup()
    await flush()
    let ok = false
    act(() => {
      ok = hook.current.applyExternal([server('a'), server('new')])
    })
    expect(ok).toBe(true)
    expect(hook.current.servers?.map((s) => s.name)).toEqual(['a', 'new'])
  })

  it('applyExternal after unmount returns false', async () => {
    const hook = setup()
    await flush()
    const apply = hook.current.applyExternal
    unmountAll()
    expect(apply([server('x')])).toBe(false)
  })
})

describe('OAuth authentication', () => {
  it('shows the waiting state, then the URL and the callback request', async () => {
    const pending = deferred<ClaudeMcpAuthResult>()
    fake.calls.authenticate.mockReturnValue(pending.promise)
    fake.calls.status.mockResolvedValue([server('a', 'needs-auth')])
    const hook = setup()
    await flush()
    act(() => hook.current.actions.authenticate(server('a', 'needs-auth')))
    expect(hook.current.auth).toEqual({ 'user:a': { awaitingCallback: false } })
    expect(hook.current.busy.has('user:a')).toBe(true)
    pending.resolve({ authUrl: 'https://auth.example/x', awaitingCallback: true })
    await flush()
    expect(hook.current.auth).toEqual({ 'user:a': { authUrl: 'https://auth.example/x', awaitingCallback: true } })
    expect(hook.current.busy.size).toBe(0)
  })

  it('authenticating again with a flow in progress is ignored', async () => {
    fake.calls.authenticate.mockResolvedValue({ awaitingCallback: false })
    fake.calls.status.mockResolvedValue([server('a', 'needs-auth')])
    const hook = setup()
    await flush()
    act(() => hook.current.actions.authenticate(server('a', 'needs-auth')))
    await flush()
    act(() => hook.current.actions.authenticate(server('a', 'needs-auth')))
    expect(fake.calls.authenticate).toHaveBeenCalledTimes(1)
  })

  it('a failure to start drops the waiting state and reloads the list', async () => {
    fake.calls.authenticate.mockResolvedValue(null)
    fake.calls.status.mockResolvedValue([server('a', 'needs-auth')])
    const hook = setup()
    await flush()
    fake.calls.status.mockClear()
    act(() => hook.current.actions.authenticate(server('a', 'needs-auth')))
    await flush()
    expect(hook.current.auth).toEqual({})
    expect(fake.calls.status).toHaveBeenCalledTimes(1)
  })

  it('cancel drops only that server authentication', async () => {
    fake.calls.authenticate.mockResolvedValue({ awaitingCallback: true })
    fake.calls.status.mockResolvedValue([server('a', 'needs-auth'), server('b', 'needs-auth')])
    const hook = setup()
    await flush()
    act(() => hook.current.actions.authenticate(server('a', 'needs-auth')))
    act(() => hook.current.actions.authenticate(server('b', 'needs-auth')))
    await flush()
    act(() => hook.current.actions.cancelAuth(server('a', 'needs-auth')))
    expect(Object.keys(hook.current.auth)).toEqual(['user:b'])
  })

  it('the authentication disappears when the server stops waiting for it', async () => {
    fake.calls.authenticate.mockResolvedValue({ awaitingCallback: true })
    fake.calls.status.mockResolvedValue([server('a', 'needs-auth')])
    const hook = setup()
    await flush()
    act(() => hook.current.actions.authenticate(server('a', 'needs-auth')))
    await flush()
    expect(Object.keys(hook.current.auth)).toEqual(['user:a'])
    fake.calls.status.mockResolvedValue([server('a', 'connected')])
    await flush(2000)
    expect(hook.current.auth).toEqual({})
    expect(hook.current.servers).toEqual([server('a')])
  })

  it('while authenticating, polling runs even without a pending server', async () => {
    fake.calls.authenticate.mockResolvedValue({ awaitingCallback: true })
    fake.calls.status.mockResolvedValue([server('a', 'needs-auth')])
    const hook = setup()
    await flush()
    act(() => hook.current.actions.authenticate(server('a', 'needs-auth')))
    await flush()
    fake.calls.status.mockClear()
    await flush(2000)
    expect(fake.calls.status).toHaveBeenCalledTimes(1)
  })
})
