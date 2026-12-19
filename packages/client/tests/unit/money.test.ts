import { describe, expect, it } from 'vitest'
import moneyFormatTable from '../../../../packages/api-types/examples/money-format.json' with { type: 'json' }
import { CurrencyMismatchError, InvalidMoneyError, OsnovaError } from '../../src/errors'
import { Money } from '../../src/money'

describe('Money class (T004 & Item 6)', () => {
  it('constructs from bigint and safe integer number', () => {
    const m1 = new Money(12345n, 'EUR', 2)
    expect(m1.amountMinor).toBe(12345n)
    expect(m1.currency).toBe('EUR')
    expect(m1.fractionDigits).toBe(2)

    const m2 = new Money(12345, 'EUR', 2)
    expect(m2.amountMinor).toBe(12345n)
  })

  it('throws InvalidMoneyError for non-integer or unsafe numbers', () => {
    expect(() => new Money(12.34, 'EUR')).toThrow(InvalidMoneyError)
    expect(() => new Money(NaN, 'EUR')).toThrow(InvalidMoneyError)
    expect(() => new Money(Infinity, 'EUR')).toThrow(InvalidMoneyError)
    expect(() => new Money(-Infinity, 'EUR')).toThrow(InvalidMoneyError)
    expect(() => new Money(Number.MAX_SAFE_INTEGER + 1000, 'EUR')).toThrow(InvalidMoneyError)
  })

  it('does not expose format(locale)', () => {
    const m = new Money(100n, 'EUR', 2) as any
    expect(m.format).toBeUndefined()
  })

  it('formats decimals correctly', () => {
    const zero = new Money(0n, 'EUR', 2)
    expect(zero.formatted).toBe('0.00')
    expect(zero.toString()).toBe('0.00')

    const oneCent = new Money(1n, 'EUR', 2)
    expect(oneCent.formatted).toBe('0.01')
    expect(oneCent.toString()).toBe('0.01')

    const neg = new Money(-505n, 'USD', 2)
    expect(neg.formatted).toBe('-5.05')
    expect(neg.toString()).toBe('-5.05')

    const jpy = new Money(1500n, 'JPY', 0)
    expect(jpy.formatted).toBe('1,500')
    expect(jpy.toString()).toBe('1500')

    const kwd = new Money(1234567n, 'KWD', 3)
    expect(kwd.formatted).toBe('1,234.567')
    expect(kwd.toString()).toBe('1234.567')
  })

  it('compares same-currency Money', () => {
    const a = new Money(100n, 'EUR', 2)
    const b = new Money(200n, 'EUR', 2)
    const c = new Money(100n, 'EUR', 2)

    expect(a.equals(c)).toBe(true)
    expect(a.equals(b)).toBe(false)
    expect(a.compare(b)).toBeLessThan(0)
    expect(b.compare(a)).toBeGreaterThan(0)
    expect(a.compare(c)).toBe(0)
  })

  it('refuses comparisons with different currencies using CurrencyMismatchError (instanceof OsnovaError)', () => {
    const eur = new Money(100n, 'EUR', 2)
    const usd = new Money(100n, 'USD', 2)

    expect(() => eur.equals(usd)).toThrow(CurrencyMismatchError)
    expect(() => eur.compare(usd)).toThrow(CurrencyMismatchError)

    try {
      eur.equals(usd)
      expect.unreachable()
    } catch (err) {
      expect(err).toBeInstanceOf(CurrencyMismatchError)
      expect(err).toBeInstanceOf(OsnovaError)
      expect((err as OsnovaError).code).toBe('CURRENCY_MISMATCH')
    }
  })

  it('pins demo catalog currencies and 0-, 3- and 4-decimal currencies from shared table', () => {
    // Demo catalog currencies: EUR, USD, GBP, JPY, CAD, CHF, AUD
    // 0-decimal: JPY, 3-decimal: BHD, KWD, 4-decimal: CLF
    const currenciesToVerify = ['EUR', 'USD', 'GBP', 'JPY', 'CAD', 'CHF', 'AUD', 'BHD', 'KWD', 'CLF']
    const matchedCases = moneyFormatTable.cases.filter((c) => currenciesToVerify.includes(c.currency))
    expect(matchedCases.length).toBeGreaterThanOrEqual(currenciesToVerify.length)

    for (const c of matchedCases) {
      const money = new Money(BigInt(c.minor), c.currency, c.decimals)
      expect(money.formatted).toBe(c.formatted)
      expect(money.toString()).toBe(c.plain)
      expect(money.currency).toBe(c.currency)
      expect(money.fractionDigits).toBe(c.decimals)
    }
  })

  it('uses default fraction digits when omitted (ISO 4217 fallback)', () => {
    const eur = new Money(100n, 'EUR')
    expect(eur.fractionDigits).toBe(2)
    const jpy = new Money(100n, 'JPY')
    expect(jpy.fractionDigits).toBe(0)
    const kwd = new Money(100n, 'KWD')
    expect(kwd.fractionDigits).toBe(3)
  })

  it('has no price arithmetic methods (rules 2, 8, 56)', () => {
    const m = new Money(100n, 'EUR', 2) as any
    expect(m.add).toBeUndefined()
    expect(m.plus).toBeUndefined()
    expect(m.subtract).toBeUndefined()
    expect(m.minus).toBeUndefined()
    expect(m.multiply).toBeUndefined()
    expect(m.times).toBeUndefined()
    expect(m.divide).toBeUndefined()
  })
})
