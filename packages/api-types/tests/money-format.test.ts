import { describe, expect, it } from 'vitest'
import table from '../examples/money-format.json'

describe('money-format test vectors', () => {
  it('contains at least 40 cases', () => {
    expect(table.cases.length).toBeGreaterThanOrEqual(40)
  })

  it('verifies integer formatting invariants', () => {
    for (const c of table.cases) {
      const minor = BigInt(c.minor)
      const abs = (minor < 0n ? -minor : minor).toString().padStart(c.decimals + 1, '0')
      const whole = abs.slice(0, abs.length - c.decimals)
      const frac = abs.slice(abs.length - c.decimals)

      let grouped = ''
      for (let i = 0; i < whole.length; i++) {
        if (i > 0 && (whole.length - i) % 3 === 0) grouped += ','
        grouped += whole[i]
      }
      const formatted = `${minor < 0n ? '-' : ''}${grouped}${c.decimals > 0 ? `.${frac}` : ''}`
      const plain = `${minor < 0n ? '-' : ''}${whole}${c.decimals > 0 ? `.${frac}` : ''}`

      expect(formatted).toBe(c.formatted)
      expect(plain).toBe(c.plain)
    }
  })
})
