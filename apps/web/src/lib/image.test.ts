import { describe, expect, it } from 'vitest'
import { dataUrlPayload, fitWithin } from './image'

describe('fitWithin', () => {
  it('scales the longest edge down and keeps the proportion', () => {
    expect(fitWithin(4032, 3024, 1568)).toEqual({ width: 1568, height: 1176 })
    expect(fitWithin(3000, 6000, 1500)).toEqual({ width: 750, height: 1500 })
  })

  it('never scales up and never reaches zero', () => {
    expect(fitWithin(800, 600, 1568)).toEqual({ width: 800, height: 600 })
    expect(fitWithin(10_000, 1, 100)).toEqual({ width: 100, height: 1 })
  })
})

describe('dataUrlPayload', () => {
  it('drops the prefix', () => {
    expect(dataUrlPayload('data:image/png;base64,AAAA')).toBe('AAAA')
  })
})
