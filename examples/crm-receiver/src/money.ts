// SPDX-License-Identifier: Apache-2.0
// Osnova amounts are integer minor units (rule 8). KeyCRM and a person want a decimal: this only converts, by string, and never
// computes a price. The one sum is of integers the quote already holds.
const ZERO_DECIMALS = new Set(['JPY', 'KRW', 'VND', 'CLP', 'ISK', 'UGX', 'PYG']);
const THREE_DECIMALS = new Set(['KWD', 'BHD', 'OMR', 'JOD', 'TND']);

export function exponent(currency: string): number {
  return ZERO_DECIMALS.has(currency) ? 0 : THREE_DECIMALS.has(currency) ? 3 : 2;
}

/** 1250000 minor units of a two-decimal currency -> "12500.00". */
export function minorToDecimal(minor: number, currency: string): string {
  if (!Number.isSafeInteger(minor)) throw new Error('an amount must be a whole number of minor units');
  const exp = exponent(currency);
  const sign = minor < 0 ? '-' : '';
  const digits = String(Math.abs(minor)).padStart(exp + 1, '0');
  const whole = digits.slice(0, digits.length - exp);
  return exp === 0 ? `${sign}${whole}` : `${sign}${whole}.${digits.slice(digits.length - exp)}`;
}

/** The number KeyCRM takes for an amount (a JSON number: that is the shape of its API). */
export function minorToNumber(minor: number, currency: string): number {
  return Number(minorToDecimal(minor, currency));
}

/** KeyCRM's decimal (a number or a string such as 122.5) back to minor units, reading the digits, not multiplying a float. */
export function decimalToMinor(value: number | string, currency: string): number {
  const exp = exponent(currency);
  let text = typeof value === 'number' ? String(value) : value.trim();
  if (/e/i.test(text)) text = Number(text).toFixed(exp);
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text);
  if (!m) throw new Error('not a decimal amount');
  const fraction = (m[3] ?? '').padEnd(exp, '0').slice(0, exp);
  const minor = Number(`${m[2]}${fraction}`);
  return m[1] === '-' ? -minor : minor;
}

/** "12 500.00 UAH", for a message to a person. */
export function displayAmount(minor: number, currency: string): string {
  const [whole = '', fraction] = minorToDecimal(minor, currency).split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${grouped}${fraction === undefined ? '' : `.${fraction}`} ${currency}`;
}
