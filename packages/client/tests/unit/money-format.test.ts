import { describe, expect, it } from 'vitest'
import table from '../../../api-types/examples/money-format.json' with { type: 'json' }
import { Money } from '../../src/money'

describe('money-format test vectors in client SDK (T003)', () => {
  it('pins all vectors from shared money-format.json table', () => {
    for (const c of table.cases) {
      const money = new Money(BigInt(c.minor), c.currency, c.decimals)
      expect(money.formatted).toBe(c.formatted)
      expect(money.toString()).toBe(c.plain)
      expect(money.currency).toBe(c.currency)
      expect(money.fractionDigits).toBe(c.decimals)
      expect(money.amountMinor).toBe(BigInt(c.minor))
    }
  })
})
