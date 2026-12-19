import { describe, expect, it } from 'vitest'
import table from '../../../api-types/examples/ui-format.json' with { type: 'json' }
import {
  formatBytes,
  formatDate,
  formatDimensions,
  formatMoney,
  formatNumber,
  formatPercent,
  formatRange,
  formatTime,
  parseDecimal,
  plural,
  type Lang,
  type PluralForms,
  type Scaled,
} from '../../src/format'

// Feature 050: every row of the shared interface format table, character for character, in both languages.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = any

const CATALOG: PluralForms = {
  en: ['{n} catalog', '{n} catalogs'],
  uk: ['{n} каталог', '{n} каталоги', '{n} каталогів', '{n} каталогу'],
}

const asValue = (v: unknown): number | Scaled =>
  typeof v === 'object' && v !== null ? { scaled: BigInt((v as { scaled: string }).scaled), scale: (v as { scale: number }).scale } : (v as number)

function render(row: Row, lang: Lang): string {
  switch (row.kind) {
    case 'money':
      return formatMoney(BigInt(row.minor as string), row.currency as string, lang, { decimals: row.decimals as number, code: row.code === true })
    case 'number':
      return formatNumber({ scaled: BigInt(row.scaled as string), scale: row.scale as number }, lang)
    case 'percent':
      return 'bps' in row
        ? formatPercent({ bps: row.bps as number }, lang)
        : formatPercent({ scaled: BigInt(row.scaled as string), scale: row.scale as number }, lang)
    case 'date':
      return formatDate(row.days as number, lang, row.style as 'short' | 'long')
    case 'time':
      return formatTime(row.minutes as number, lang)
    case 'range':
      return formatRange(asValue(row.lo), asValue(row.hi), (lang === 'uk' ? row.unit_uk : row.unit_en) as string, lang)
    case 'dimensions':
      return formatDimensions(row.w as number, row.h as number, (lang === 'uk' ? row.unit_uk : row.unit_en) as string, lang)
    case 'bytes':
      return formatBytes(row.n as number, lang)
    case 'plural':
      return plural(asValue(row.value), (row.forms as PluralForms | undefined) ?? CATALOG, lang)
    default:
      throw new Error(`unknown kind ${row.kind}`)
  }
}

describe('ui-format.json', () => {
  const rows = table.cases as Row[]

  it('has rows of every kind', () => {
    const kinds = new Set(rows.map((r) => r.kind))
    for (const k of ['money', 'number', 'percent', 'date', 'time', 'range', 'dimensions', 'bytes', 'plural', 'parse']) expect(kinds.has(k)).toBe(true)
  })

  for (const [i, row] of rows.entries()) {
    if (row.kind === 'parse') {
      it(`parse #${i}: ${JSON.stringify(row.text)} at scale ${row.scale} (${row.lang})`, () => {
        const got = parseDecimal(row.text as string, row.scale as number, row.lang as Lang)
        if ('error' in row) expect(got).toEqual({ ok: false, reason: row.error })
        else expect(got).toEqual({ ok: true, scaled: BigInt(row.scaled as string) })
      })
      continue
    }
    for (const lang of ['en', 'uk'] as const) {
      it(`${row.kind} #${i} (${lang})`, () => {
        expect(render(row, lang)).toBe(row[lang])
      })
    }
  }
})

describe('format guards', () => {
  it('refuses unsafe numbers', () => {
    expect(() => formatMoney(0.5, 'UAH', 'uk')).toThrow(RangeError)
    expect(() => formatDate(-1, 'uk', 'short')).toThrow(RangeError)
    expect(() => formatTime(1440, 'uk')).toThrow(RangeError)
  })

  it('a form without {n} gets the number in front', () => {
    expect(plural(5, { en: ['day', 'days'], uk: ['день', 'дні', 'днів', 'дня'] }, 'uk')).toBe('5 днів')
  })
})
