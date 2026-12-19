// @osnova-cpq/client/format: interface formatting for English and Ukrainian, an optional entry outside the core budget.
// Digit arithmetic on integers and bigint only: no Intl number or date formatting (its output follows the browser's ICU version),
// no floating point (rules 8, 78, 107). The shared table packages/api-types/examples/ui-format.json pins every function.
import { civilFromDays, MAX_DAY, MAX_MINUTE } from './dates'

export type Lang = 'en' | 'uk'
/** A value in a question's scale: 25 with scale 1 is 2.5. */
export type Scaled = { scaled: bigint | number; scale: number }
export type PluralForms = { en: [one: string, other: string]; uk: [one: string, few: string, many: string, other: string] }

const NBSP = ' '
const MINUS = '−'

function toBig(v: bigint | number, what: string): bigint {
  if (typeof v === 'bigint') return v
  if (!Number.isSafeInteger(v)) throw new RangeError(`${what} must be a safe integer`)
  return BigInt(v)
}

function group(digits: string, sep: string): string {
  if (digits.length < 4) return digits
  let out = ''
  for (let i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 === 0) out += sep
    out += digits[i]
  }
  return out
}

/** Unsigned text of |v| / 10^scale with exactly `scale` decimals, grouped for the language. */
function digitsOf(abs: bigint, scale: number, lang: Lang): string {
  const raw = abs.toString().padStart(scale + 1, '0')
  const whole = group(raw.slice(0, raw.length - scale), lang === 'uk' ? NBSP : ',')
  return scale > 0 ? `${whole}${lang === 'uk' ? ',' : '.'}${raw.slice(raw.length - scale)}` : whole
}

function scaledParts(value: bigint | number | Scaled): { v: bigint; scale: number } {
  if (typeof value === 'object') {
    if (!Number.isInteger(value.scale) || value.scale < 0 || value.scale > 18) throw new RangeError('scale must be 0 to 18')
    return { v: toBig(value.scaled, 'value'), scale: value.scale }
  }
  return { v: toBig(value, 'value'), scale: 0 }
}

const SYMBOLS: Record<string, string> = { UAH: '₴', EUR: '€', USD: '$' }
const FRACTION_DIGITS: Record<string, number> = { JPY: 0, KRW: 0, VND: 0, CLP: 0, ISK: 0, HUF: 2, BHD: 3, KWD: 3, OMR: 3, JOD: 3, TND: 3 }

/**
 * An amount in minor units: «1 234,50 ₴», «1 234,50 €» in Ukrainian; "UAH 1,234.50", "€1,234.50" in English.
 * `code: true` writes the currency code in both languages (pickers, exports).
 */
export function formatMoney(minorUnits: bigint | number, currency: string, lang: Lang, opts: { decimals?: number; code?: boolean } = {}): string {
  const v = toBig(minorUnits, 'amount')
  const cur = currency.toUpperCase()
  const scale = opts.decimals ?? FRACTION_DIGITS[cur] ?? 2
  const sign = v < 0n ? MINUS : ''
  const body = digitsOf(v < 0n ? -v : v, scale, lang)
  const symbol = opts.code ? undefined : SYMBOLS[cur]
  if (lang === 'uk') return `${sign}${body}${NBSP}${symbol ?? cur}`
  if (symbol && cur !== 'UAH') return `${sign}${symbol}${body}`
  return `${sign}${cur}${NBSP}${body}`
}

/** A number or a scaled value: «1 234,5» / "1,234.5"; negatives with U+2212. */
export function formatNumber(value: bigint | number | Scaled, lang: Lang): string {
  const { v, scale } = scaledParts(value)
  return `${v < 0n ? MINUS : ''}${digitsOf(v < 0n ? -v : v, scale, lang)}`
}

/** A percentage from basis points (trailing zeros dropped) or a scaled percent: «20 %» / "20%". */
export function formatPercent(value: { bps: number } | Scaled, lang: Lang): string {
  let text: string
  if ('bps' in value) {
    text = formatNumber({ scaled: value.bps, scale: 2 }, lang)
      .replace(/([.,]\d*?)0+$/, '$1')
      .replace(/[.,]$/, '')
  } else {
    text = formatNumber(value, lang)
  }
  return lang === 'uk' ? `${text}${NBSP}%` : `${text}%`
}

const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const MONTHS_UK = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня']
const pad2 = (n: number) => String(n).padStart(2, '0')

/** A calendar day count: short «15.01.2027» / "01/15/2027", long «15 січня 2027 р.» / "January 15, 2027". */
export function formatDate(days: number, lang: Lang, style: 'short' | 'long'): string {
  if (!Number.isInteger(days) || days < 0 || days > MAX_DAY) throw new RangeError('days must be 0 to 2,932,896')
  const { y, m, d } = civilFromDays(days)
  if (style === 'short') return lang === 'uk' ? `${pad2(d)}.${pad2(m)}.${y}` : `${pad2(m)}/${pad2(d)}/${y}`
  return lang === 'uk' ? `${d} ${MONTHS_UK[m - 1]} ${y}${NBSP}р.` : `${MONTHS_EN[m - 1]} ${d}, ${y}`
}

/** Minutes since midnight: «14:30» / "2:30 PM". */
export function formatTime(minutes: number, lang: Lang): string {
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > MAX_MINUTE) throw new RangeError('minutes must be 0 to 1439')
  const h = Math.floor(minutes / 60)
  const mm = pad2(minutes % 60)
  if (lang === 'uk') return `${pad2(h)}:${mm}`
  return `${h % 12 === 0 ? 12 : h % 12}:${mm} ${h < 12 ? 'AM' : 'PM'}`
}

const withUnit = (text: string, unit: string) => (unit ? `${text}${NBSP}${unit}` : text)

/** «від 300 до 6 000 мм» / "300–6,000 mm"; the unit is given in the page language. */
export function formatRange(lo: number | Scaled, hi: number | Scaled, unit: string, lang: Lang): string {
  const a = formatNumber(lo, lang)
  const b = formatNumber(hi, lang)
  return lang === 'uk' ? withUnit(`від ${a} до ${b}`, unit) : withUnit(`${a}–${b}`, unit)
}

/** «1 200 × 1 400 мм». */
export function formatDimensions(w: number, h: number, unit: string, lang: Lang): string {
  return withUnit(`${formatNumber(w, lang)}${NBSP}×${NBSP}${formatNumber(h, lang)}`, unit)
}

const BYTE_UNITS = { en: ['B', 'KB', 'MB', 'GB', 'TB'], uk: ['Б', 'КБ', 'МБ', 'ГБ', 'ТБ'] }

/** A size in bytes with 1 KB = 1,024 bytes and one decimal at most: «1,5 МБ» / "1.5 MB". */
export function formatBytes(n: number, lang: Lang): string {
  const v = toBig(n, 'bytes')
  if (v < 0n) throw new RangeError('bytes must not be negative')
  let k = 0
  while (k < 4 && v >= 1024n ** BigInt(k + 1)) k++
  const unit = BYTE_UNITS[lang][k]
  if (k === 0) return `${v}${NBSP}${unit}`
  const div = 1024n ** BigInt(k)
  const tenths = (v * 10n + div / 2n) / div
  const text = tenths % 10n === 0n ? formatNumber(tenths / 10n, lang) : formatNumber({ scaled: tenths, scale: 1 }, lang)
  return `${text}${NBSP}${unit}`
}

/**
 * A count with its noun in agreement. Ukrainian has four forms: one (1, 21), few (2–4, 22), many (0, 5–20, 11–14) and other
 * (any value written with decimals: «1,5 каталогу»). Each form may contain "{n}"; a form without it gets "{n} " in front.
 */
export function plural(value: bigint | number | Scaled, forms: PluralForms, lang: Lang): string {
  const { v, scale } = scaledParts(value)
  const n = formatNumber(value, lang)
  let form: string
  if (lang === 'en') {
    form = scale === 0 && v === 1n ? forms.en[0] : forms.en[1]
  } else if (scale > 0) {
    form = forms.uk[3]
  } else {
    const a = v < 0n ? -v : v
    const d10 = a % 10n
    const d100 = a % 100n
    form = d10 === 1n && d100 !== 11n ? forms.uk[0] : d10 >= 2n && d10 <= 4n && (d100 < 12n || d100 > 14n) ? forms.uk[1] : forms.uk[2]
  }
  return form.includes('{n}') ? form.split('{n}').join(n) : `${n} ${form}`
}

export type ParseResult = { ok: true; scaled: bigint } | { ok: false; reason: 'empty' | 'syntax' | 'too_precise' }

/**
 * Typed text to an exact integer in `scale`, never rounded. Ukrainian takes "," or "." as the decimal mark; English takes "."
 * (or a single "," that is not a thousands group). Spaces (U+0020, U+00A0, U+202F) group thousands; "-" or "−" is the minus.
 */
export function parseDecimal(text: string, scale: number, lang: Lang): ParseResult {
  let s = text.replace(/[   ]/g, '')
  if (s === '') return { ok: false, reason: 'empty' }
  let neg = false
  if (s[0] === '-' || s[0] === MINUS) {
    neg = true
    s = s.slice(1)
  }
  let whole: string
  let frac = ''
  if (lang === 'uk') {
    const marks = s.match(/[.,]/g) ?? []
    if (marks.length > 1) return { ok: false, reason: 'syntax' }
    ;[whole, frac = ''] = s.split(/[.,]/) as [string, string?]
    if (marks.length === 1 && frac === '') return { ok: false, reason: 'syntax' }
  } else {
    const dot = s.split('.')
    if (dot.length > 2) return { ok: false, reason: 'syntax' }
    if (dot.length === 2) {
      if (dot[1] === '') return { ok: false, reason: 'syntax' }
      frac = dot[1] as string
      whole = dot[0] as string
      if (whole.includes(',')) {
        if (!/^\d{1,3}(,\d{3})+$/.test(whole)) return { ok: false, reason: 'syntax' }
        whole = whole.replace(/,/g, '')
      }
    } else if (/^\d{1,3}(,\d{3})+$/.test(s)) {
      whole = s.replace(/,/g, '')
    } else {
      const parts = s.split(',')
      if (parts.length > 2 || (parts.length === 2 && parts[1] === '')) return { ok: false, reason: 'syntax' }
      whole = parts[0] as string
      frac = parts[1] ?? ''
    }
  }
  if (whole === '' && frac === '') return { ok: false, reason: 'syntax' }
  if (!/^\d*$/.test(whole) || !/^\d*$/.test(frac)) return { ok: false, reason: 'syntax' }
  if (frac.length > scale) return { ok: false, reason: 'too_precise' }
  const v = BigInt(`${whole || '0'}${frac.padEnd(scale, '0')}`)
  return { ok: true, scaled: neg ? -v : v }
}
