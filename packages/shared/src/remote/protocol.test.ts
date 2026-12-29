import { describe, expect, it } from 'vitest'
import {
  decodeFrame,
  parseDesktopFrame,
  parseRelayToDesktop,
  parseRelayToWeb,
  parseWebFrame,
  REMOTE_PROTOCOL_VERSION
} from './protocol'
import { desktopRpcSpec, isDesktopRpcMethod } from './rpc'

describe('decodeFrame', () => {
  it('returns the object of a JSON text frame and null for anything else', () => {
    expect(decodeFrame('{"t":"ping"}')).toEqual({ t: 'ping' })
    expect(decodeFrame('[1]')).toBeNull()
    expect(decodeFrame('"x"')).toBeNull()
    expect(decodeFrame('{oops')).toBeNull()
  })
})

describe('parseDesktopFrame', () => {
  it('accepts a hello with the token, defaulting a missing platform', () => {
    expect(
      parseDesktopFrame({ t: 'hello', v: REMOTE_PROTOCOL_VERSION, token: 'tk', name: 'mac', appVersion: '0.8.0' })
    ).toEqual({ t: 'hello', v: 1, token: 'tk', name: 'mac', appVersion: '0.8.0', platform: '' })
    expect(parseDesktopFrame({ t: 'hello', v: 1, token: '', name: 'mac', appVersion: '1' })).toBeNull()
  })

  it('accepts ok and error results, and rejects an error without a code', () => {
    expect(parseDesktopFrame({ t: 'result', rpcId: 'r1', ok: true, value: [1] })).toEqual({
      t: 'result',
      rpcId: 'r1',
      ok: true,
      value: [1]
    })
    expect(
      parseDesktopFrame({ t: 'result', rpcId: 'r1', ok: false, error: { code: 'user', message: 'no' } })
    ).toMatchObject({ ok: false, error: { code: 'user', message: 'no' } })
    expect(parseDesktopFrame({ t: 'result', rpcId: 'r1', ok: false, error: { message: 'no' } })).toBeNull()
    expect(parseDesktopFrame({ t: 'result', ok: true })).toBeNull()
  })

  it('accepts events with a sequence and pushes with a full target', () => {
    const event = { type: 'workspaces', workspaces: [] }
    expect(parseDesktopFrame({ t: 'event', seq: 3, event })).toEqual({ t: 'event', seq: 3, event })
    expect(parseDesktopFrame({ t: 'event', event })).toBeNull()
    const push = { tag: 'a', title: 'T', body: 'B', target: { workspaceId: 'w', conversationId: 'c' } }
    expect(parseDesktopFrame({ t: 'push', push })).toEqual({ t: 'push', push })
    expect(parseDesktopFrame({ t: 'push', push: { ...push, target: { workspaceId: 'w' } } })).toBeNull()
  })

  it('drops unknown frame types', () => {
    expect(parseDesktopFrame({ t: 'rpc' })).toBeNull()
    expect(parseDesktopFrame({})).toBeNull()
  })
})

describe('parseRelayToDesktop', () => {
  it('accepts rpc calls with argument arrays and interest lists of full targets', () => {
    expect(parseRelayToDesktop({ t: 'rpc', rpcId: 'r', deviceId: 'd', method: 'send', args: ['w', 'c'] })).toEqual({
      t: 'rpc',
      rpcId: 'r',
      deviceId: 'd',
      method: 'send',
      args: ['w', 'c']
    })
    expect(parseRelayToDesktop({ t: 'rpc', rpcId: 'r', deviceId: 'd', method: 'send', args: 'x' })).toBeNull()
    expect(parseRelayToDesktop({ t: 'interest', targets: [{ workspaceId: 'w', conversationId: 'c' }] })).toEqual({
      t: 'interest',
      targets: [{ workspaceId: 'w', conversationId: 'c' }]
    })
    expect(parseRelayToDesktop({ t: 'interest', targets: [{ workspaceId: 'w' }] })).toBeNull()
  })
})

describe('parseWebFrame', () => {
  it('accepts rpc and subscriptions, rejecting overlong ids', () => {
    expect(parseWebFrame({ t: 'subscribe', desktopId: 'd', workspaceId: 'w', conversationId: 'c' })).toEqual({
      t: 'subscribe',
      desktopId: 'd',
      workspaceId: 'w',
      conversationId: 'c'
    })
    expect(parseWebFrame({ t: 'rpc', rpcId: 'x'.repeat(201), desktopId: 'd', method: 'm', args: [] })).toBeNull()
    expect(parseWebFrame({ t: 'welcome' })).toBeNull()
  })
})

describe('parseRelayToWeb', () => {
  it('accepts hello and desktop lists only with well formed desktops', () => {
    const desktop = { id: 'd', name: 'mac', online: true, platform: null, appVersion: null, lastSeenAt: null }
    expect(parseRelayToWeb({ t: 'hello', deviceId: 'p', deviceName: 'phone', desktops: [desktop] })).toMatchObject({
      t: 'hello',
      desktops: [desktop]
    })
    expect(parseRelayToWeb({ t: 'desktops', desktops: [{ id: 'd' }] })).toBeNull()
  })
})

describe('desktopRpcSpec', () => {
  it('knows its own methods and nothing inherited from Object', () => {
    expect(isDesktopRpcMethod('open')).toBe(true)
    expect(isDesktopRpcMethod('toString')).toBe(false)
    expect(isDesktopRpcMethod(42)).toBe(false)
    expect(Object.values(desktopRpcSpec).every((e) => e.timeoutMs > 0)).toBe(true)
  })
})
