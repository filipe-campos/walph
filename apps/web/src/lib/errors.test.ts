import { describe, expect, it } from 'vitest'
import { RpcError } from '../remote/socket'
import { errorText, failureCode } from './errors'

describe('errorText', () => {
  it('words the relay failures and keeps the desktop message', () => {
    expect(errorText(new RpcError({ code: 'desktopOffline', message: 'The desktop is offline' }))).toBe(
      'O computador está offline.'
    )
    expect(errorText(new RpcError({ code: 'timeout', message: '' }))).toBe('O computador não respondeu a tempo.')
    expect(errorText(new RpcError({ code: 'user', message: 'Sessão fechada' }))).toBe('Sessão fechada')
    expect(errorText(new RpcError({ code: 'unexpected', message: '' }))).toBe('Algo deu errado. Tente de novo.')
  })

  it('falls back to the message of a plain error', () => {
    expect(errorText(new Error('boom'))).toBe('boom')
    expect(errorText('nope')).toBe('Algo deu errado. Tente de novo.')
  })
})

describe('failureCode', () => {
  it('reads the code of an rpc failure only', () => {
    expect(failureCode(new RpcError({ code: 'conversationGone', message: '' }))).toBe('conversationGone')
    expect(failureCode(new Error('x'))).toBeNull()
  })
})
