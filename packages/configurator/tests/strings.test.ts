import { describe, expect, it } from 'vitest'
import errors from '../../api-types/schemas/error-response.schema.json' with { type: 'json' }
import quoteErrors from '../../api-types/schemas/quote-error.schema.json' with { type: 'json' }
import { BUYER_ERROR_CODES, errorSentence, fill, strings } from '../src/strings'

const codesOf = (schema: unknown): string[] => {
  const known = JSON.stringify(schema).match(/"x-known-values":\s*\[([^\]]*)\]/)
  return known ? [...(known[1] as string).matchAll(/"([A-Z_]+)"/g)].map((m) => m[1] as string) : []
}
const all = [...new Set([...codesOf(quoteErrors), ...codesOf(errors)])]

describe('a sentence for every public error code, in both languages (rule 58)', () => {
  it('has codes to check', () => expect(all.length).toBeGreaterThan(20))
  for (const lang of ['en', 'uk'] as const) {
    it(`gives ${lang} a specific sentence and next step, never the generic fallback and never a raw code`, () => {
      const generic = lang === 'uk' ? 'Щось пішло не так.' : 'Something went wrong.'
      for (const code of all) {
        const s = errorSentence(code, lang)
        expect(s, code).not.toContain(generic)
        expect(s, code).not.toContain(code)
      }
    })
  }

  it('words the codes a buyer can meet in the storefront’s own wording', () => {
    expect(errorSentence('CATALOG_NOT_RELEASED', 'en')).toBe('This catalog is not open for public quote requests yet. Contact the seller directly.')
    for (const code of BUYER_ERROR_CODES) expect(errorSentence(code, 'uk')).toMatch(/[А-Яа-яІіЇїЄєҐґ]/)
  })
})

describe('interface strings', () => {
  it('has every key in both languages, and the same placeholders in both', () => {
    const en = strings('en') as unknown as Record<string, string>
    const uk = strings('uk') as unknown as Record<string, string>
    expect(Object.keys(uk).sort()).toEqual(Object.keys(en).sort())
    const names = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
    for (const key of Object.keys(en)) expect(names(uk[key] as string), key).toEqual(names(en[key] as string))
  })

  it('fills placeholders and leaves nothing behind', () => {
    expect(fill('Step {n} of {total}', { n: 2, total: 5 })).toBe('Step 2 of 5')
    expect(fill('Go to {name}')).toBe('Go to ')
  })
})
