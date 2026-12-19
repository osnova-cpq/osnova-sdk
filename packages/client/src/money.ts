// Money value object: integer minor units, formatting only, zero arithmetic (rules 8 and 56).
import { CurrencyMismatchError, InvalidMoneyError } from './errors'

const ISO_4217_EXPONENTS: Record<string, number> = {
  // 0 decimals
  BIF: 0,
  CLP: 0,
  DJF: 0,
  GNF: 0,
  ISK: 0,
  JPY: 0,
  KMF: 0,
  KRW: 0,
  PYG: 0,
  RWF: 0,
  UGX: 0,
  VND: 0,
  VUV: 0,
  XAF: 0,
  XOF: 0,
  XPF: 0,
  // 3 decimals
  BHD: 3,
  IQD: 3,
  JOD: 3,
  KWD: 3,
  LYD: 3,
  OMR: 3,
  TND: 3,
  // 4 decimals
  CLF: 4,
}

export function defaultFractionDigits(currency: string): number {
  return ISO_4217_EXPONENTS[currency.toUpperCase()] ?? 2
}

/** Formats an integer minor amount into a grouped decimal string without floating point. */
export function formatMinorUnits(amountMinor: bigint, fractionDigits: number, grouped: boolean): string {
  const isNeg = amountMinor < 0n
  const abs = (isNeg ? -amountMinor : amountMinor).toString().padStart(fractionDigits + 1, '0')
  const whole = abs.slice(0, abs.length - fractionDigits)
  const frac = abs.slice(abs.length - fractionDigits)

  let wholeStr = whole
  if (grouped) {
    let g = ''
    for (let i = 0; i < whole.length; i++) {
      if (i > 0 && (whole.length - i) % 3 === 0) g += ','
      g += whole[i]
    }
    wholeStr = g
  }

  return `${isNeg ? '-' : ''}${wholeStr}${fractionDigits > 0 ? `.${frac}` : ''}`
}

export class Money {
  readonly amountMinor: bigint
  readonly currency: string
  readonly fractionDigits: number

  constructor(amountMinor: bigint | number, currency: string, fractionDigits?: number) {
    if (typeof amountMinor === 'number') {
      if (!Number.isSafeInteger(amountMinor)) {
        throw new InvalidMoneyError(`Amount minor must be a safe integer, got ${amountMinor}`)
      }
      this.amountMinor = BigInt(amountMinor)
    } else {
      this.amountMinor = amountMinor
    }
    this.currency = currency.toUpperCase()
    this.fractionDigits = fractionDigits !== undefined ? fractionDigits : defaultFractionDigits(this.currency)
  }

  /**
   * Grouped formatted string, e.g. "12,345.67", "-0.01", "1,500".
   * Formats exactly as the quote PDF does.
   */
  get formatted(): string {
    return formatMinorUnits(this.amountMinor, this.fractionDigits, true)
  }

  /**
   * Plain decimal representation without thousands separators, e.g. "12345.67", "-0.01", "1500".
   */
  toString(): string {
    return formatMinorUnits(this.amountMinor, this.fractionDigits, false)
  }

  equals(other: Money): boolean {
    if (this.currency !== other.currency) {
      throw new CurrencyMismatchError(this.currency, other.currency)
    }
    return this.amountMinor === other.amountMinor
  }

  compare(other: Money): number {
    if (this.currency !== other.currency) {
      throw new CurrencyMismatchError(this.currency, other.currency)
    }
    if (this.amountMinor < other.amountMinor) return -1
    if (this.amountMinor > other.amountMinor) return 1
    return 0
  }
}
