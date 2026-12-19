import { describe, expect, it } from 'vitest'
import { formatScaled, parseScaled } from '../../src/scaled'

describe('scaled integers (T006)', () => {
  it('parses scaled text to integers with no floating point', () => {
    expect(parseScaled('2.5', 1)).toBe(25)
    expect(parseScaled('2.50', 2)).toBe(250)
    expect(parseScaled('0', 0)).toBe(0)
    expect(parseScaled('100', 0)).toBe(100)
    expect(parseScaled('-12.34', 2)).toBe(-1234)
    expect(parseScaled('0.05', 2)).toBe(5)
    expect(parseScaled('0.5', 2)).toBe(50)
  })

  it('rejects invalid inputs and excessive decimals', () => {
    expect(parseScaled('2.55', 1)).toBeNull()
    expect(parseScaled('abc', 1)).toBeNull()
    expect(parseScaled('', 1)).toBeNull()
    expect(parseScaled('1.2.3', 1)).toBeNull()
    expect(parseScaled('12345678901234567', 0)).toBeNull() // > 16 digits
  })

  it('formats scaled integers to text', () => {
    expect(formatScaled(25, 1)).toBe('2.5')
    expect(formatScaled(250, 2)).toBe('2.50')
    expect(formatScaled(0, 2)).toBe('0.00')
    expect(formatScaled(-1234, 2)).toBe('-12.34')
    expect(formatScaled(1234567, 2, true)).toBe('12,345.67')
    expect(formatScaled(2027, 0, false)).toBe('2027')
    expect(formatScaled(2027, 0, true)).toBe('2,027')
  })
})
