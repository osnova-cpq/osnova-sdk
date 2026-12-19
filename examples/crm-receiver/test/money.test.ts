// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { decimalToMinor, displayAmount, minorToDecimal, minorToNumber } from '../src/money';

describe('money', () => {
  it('converts minor units to a decimal by string, for two-, zero- and three-decimal currencies', () => {
    expect(minorToDecimal(1250000, 'UAH')).toBe('12500.00');
    expect(minorToDecimal(5, 'EUR')).toBe('0.05');
    expect(minorToDecimal(-1999, 'USD')).toBe('-19.99');
    expect(minorToDecimal(1500, 'JPY')).toBe('1500');
    expect(minorToDecimal(12345, 'KWD')).toBe('12.345');
    expect(minorToNumber(2004000, 'UAH')).toBe(20040);
  });

  it('reads KeyCRM\'s decimal back without a float multiplication', () => {
    expect(decimalToMinor(122.5, 'UAH')).toBe(12250);
    expect(decimalToMinor('16700.00', 'UAH')).toBe(1670000);
    expect(decimalToMinor(0.29, 'UAH')).toBe(29); // 0.29 * 100 is 28.999999999999996 in floating point
    expect(decimalToMinor('1e-7', 'UAH')).toBe(0);
    expect(() => decimalToMinor('twelve', 'UAH')).toThrow();
  });

  it('refuses an amount that is not a whole number of minor units', () => {
    expect(() => minorToDecimal(1.5, 'UAH')).toThrow();
  });

  it('formats an amount for a person with a no-break space between thousands', () => {
    expect(displayAmount(123456789, 'UAH')).toBe('1 234 567.89 UAH');
  });
});
