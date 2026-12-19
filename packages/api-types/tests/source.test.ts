// Feature 037: catalog source format 1. The schema accepts the example and the samples, refuses what the database refuses
// structurally, and the canonical writer follows the schema's member order.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import Ajv2020 from 'ajv/dist/2020.js'
import { describe, expect, it } from 'vitest'
import { SOURCE_MEMBER_ORDER, canonicalSource } from '../src/source/canonical'
import { validateCatalogSource, validateImportResult } from '../src/generated/validators.cjs'
import { examplesDir, readJson, readSchema, registerKeywords, root, schemaFiles, schemasDir } from './load'

type Json = any // eslint-disable-line @typescript-eslint/no-explicit-any
const schema = readJson(join(schemasDir, 'catalog-source.schema.json')) as Json
const example = (): Json => structuredClone(readJson(join(examplesDir, 'catalog-source.json')))
const sample = (code: string): Json => readJson(join(root, 'samples', `${code}.json`))
const SAMPLES = [
  ...(readJson(join(root, 'samples/index.json')) as Json[]),
  ...(readJson(join(root, 'samples/index-formulas.json')) as Json[]),
  ...(readJson(join(root, 'samples/index-solar-starter.json')) as Json[]),
  ...(readJson(join(root, 'samples/index-order-samples.json')) as Json[]),
  ...(readJson(join(root, 'samples/index-dealer-samples.json')) as Json[]),
  ...(readJson(join(root, 'samples/index-drawing-v3-samples.json')) as Json[]),
  ...(readJson(join(root, 'samples/index-shade-samples.json')) as Json[]),
  ...(readJson(join(root, 'samples/index-mirror-samples.json')) as Json[]),
  ...(readJson(join(root, 'samples/index-door-samples.json')) as Json[]),
  ...(readJson(join(root, 'samples/index-glazing-samples.json')) as Json[]),
  ...(readJson(join(root, 'samples/index-shower-samples.json')) as Json[]),
  ...(readJson(join(root, 'samples/index-countertop-samples.json')) as Json[]),
  ...(readJson(join(root, 'samples/index-gate-samples.json')) as Json[]),
  ...(readJson(join(root, 'samples/index-canopy-samples.json')) as Json[]),
  ...(readJson(join(root, 'samples/index-wardrobe-samples.json')) as Json[]),
  ...(readJson(join(root, 'samples/index-kitchen-samples.json')) as Json[]),
  // spec 106: the English twins of the Ukrainian demo samples (scripts/check-twins.mjs holds each pair equal)
  ...(readJson(join(root, 'samples/index-en-twins.json')) as Json[]),
  // the English twins of the two Ukrainian samples that had none: seeded by migration 0014, not 0003 (an applied migration is not edited)
  ...(readJson(join(root, 'samples/index-m0014-en-twins.json')) as Json[]),
  // Package EXPORT-EUR: the export wardrobe samples (euros only), seeded by migration 0047
  ...(readJson(join(root, 'samples/index-m0047-export-eur.json')) as Json[]),
  // Package PREFAB-STARTER: the prefabricated house samples, seeded by migration 0051
  ...(readJson(join(root, 'samples/index-m0051-prefab-house.json')) as Json[]),
].map((s) => s.code as string)

const ajv = new Ajv2020({ strict: true, allErrors: true })
registerKeywords(ajv)
for (const f of schemaFiles()) ajv.addSchema(readSchema(join(schemasDir, f)), f)
const valid = ajv.getSchema('catalog-source.schema.json')!
const validDocument = ajv.getSchema('catalog-document.schema.json')!
const documentExample = (): Json => structuredClone(readJson(join(examplesDir, 'catalog-document.json')))

describe('catalog source schema', () => {
  it('accepts the example and every sample, with the published validator too', () => {
    for (const doc of [example(), ...SAMPLES.map(sample)]) {
      expect(valid(doc), JSON.stringify(valid.errors)).toBe(true)
      expect(validateCatalogSource(doc)).toBe(true)
    }
  })
  it('refuses an unknown member at every level', () => {
    const cases: Array<(d: Json) => void> = [
      (d) => { d.colour = 1 },
      (d) => { d.features[0].colour = 1 },
      (d) => { d.features[0].options[0].colour = 1 },
      (d) => { d.prices[0].colour = 1 },
    ]
    for (const change of cases) { const d = example(); change(d); expect(valid(d)).toBe(false) }
  })
  it('refuses money as a JSON number, another format, and a broken option reference', () => {
    const a = example(); a.prices[0].amounts.UAH = 150000; expect(valid(a)).toBe(false)
    const b = example(); b.format = 2; expect(valid(b)).toBe(false)
    const c = example(); c.prices[1].when = ['size']; expect(valid(c)).toBe(false)
  })
  it('describes every member (agents read the descriptions)', () => {
    const walk = (n: Json, path: string): void => {
      if (!n || typeof n !== 'object') return
      for (const [k, v] of Object.entries(n.properties ?? {})) {
        expect((v as Json).description, `${path}.${k}`).toBeTruthy()
        walk(v, `${path}.${k}`)
      }
      for (const [k, v] of Object.entries(n.$defs ?? {})) walk(v, `${path}.$defs.${k}`)
    }
    walk(schema, 'catalog-source')
  })
  it('import results validate', () => {
    expect(validateImportResult(readJson(join(examplesDir, 'import-result.json')))).toBe(true)
  })
  it('accepts a valid configurator_url and refuses non-https, missing {query}, and 1025 characters', () => {
    const ok = example()
    ok.configurator_url = 'https://shop.example/c/acme?{query}'
    expect(valid(ok), JSON.stringify(valid.errors)).toBe(true)
    expect(validateCatalogSource(ok)).toBe(true)

    const okMax = example()
    const prefix = 'https://shop.example/'
    const suffix = '?{query}'
    okMax.configurator_url = `${prefix}${'a'.repeat(1024 - prefix.length - suffix.length)}${suffix}`
    expect(okMax.configurator_url.length).toBe(1024)
    expect(valid(okMax), JSON.stringify(valid.errors)).toBe(true)

    for (const bad of [
      'http://shop.example/c/acme?{query}',
      'https://shop.example/c/acme',
      `${prefix}${'a'.repeat(1025 - prefix.length - suffix.length)}${suffix}`,
    ]) {
      const doc = example()
      doc.configurator_url = bad
      expect(valid(doc), bad).toBe(false)
      expect(validateCatalogSource(doc), bad).toBe(false)
    }
  })
  it('catalog document schema accepts configurator_url and its absence', () => {
    const without = documentExample()
    expect('configurator_url' in without).toBe(false)
    expect(validDocument(without), JSON.stringify(validDocument.errors)).toBe(true)

    const withUrl = documentExample()
    withUrl.configurator_url = 'https://shop.example/c/acme?{query}'
    expect(validDocument(withUrl), JSON.stringify(validDocument.errors)).toBe(true)
  })
})

describe('canonical writer', () => {
  it('lists the members of every definition in the schema order', () => {
    const defs: Record<string, Json> = { CatalogSource: schema, ...schema.$defs }
    for (const [name, def] of Object.entries(defs)) {
      if (def.type !== 'object' || !def.properties) continue
      expect(SOURCE_MEMBER_ORDER[name]?.map(([m]) => m), name).toEqual(Object.keys(def.properties))
    }
  })
  it('orders members, sorts maps by code point, keeps lists, ends with a newline', () => {
    const text = canonicalSource({ prices: [{ amounts: { UAH: '1', EUR: '2' }, kind: 'fixed', name: 'B', code: 'b' }], format: 1 })
    expect(text).toBe('{\n  "format": 1,\n  "prices": [\n    {\n      "code": "b",\n      "name": "B",\n      "kind": "fixed",\n      "amounts": {\n        "EUR": "2",\n        "UAH": "1"\n      }\n    }\n  ]\n}\n')
  })
  it('is idempotent and keeps non-Latin text as it is', () => {
    for (const code of SAMPLES) {
      const text = readFileSync(join(root, 'samples', `${code}.json`), 'utf8')
      expect(canonicalSource(JSON.parse(text)), code).toBe(text)
    }
    expect(canonicalSource({ format: 1, features: [{ code: 'm', name: 'Модель', options: [] }] })).toContain('"Модель"')
  })
  it('the example file is canonical', () => {
    const text = readFileSync(join(examplesDir, 'catalog-source.json'), 'utf8')
    expect(canonicalSource(JSON.parse(text))).toBe(text)
  })
  it('puts configurator_url last', () => {
    const text = canonicalSource({
      configurator_url: 'https://shop.example/c/acme?{query}',
      price_lists: [],
      format: 1,
    })
    expect(Object.keys(JSON.parse(text))).toEqual(['format', 'price_lists', 'configurator_url'])
  })
})

/** A sample without some questions: the questions, the prices they turn on, the conditions and rules that name them. */
function withoutQuestions(src: Json, codes: string[]): Json {
  const out = structuredClone(src) as Json
  out.features = out.features.filter((f: Json) => !codes.includes(f.code))
  for (const key of ['prices', 'rate_prices']) if (out[key]) out[key] = out[key].filter((p: Json) => !codes.includes(p.when?.[0]))
  if (out.conditions) out.conditions = out.conditions.filter((c: Json) => !codes.includes(c.target.feature) && !codes.includes(c.when.options?.[0]?.[0]))
  if (out.rules) out.rules = out.rules.filter((r: Json) => !codes.includes(r.if[0]) && !codes.includes(r.then[0]))
  return out
}

describe('samples', () => {
  // feature 097: the sample files themselves (the migrations that seed them are checked in repository.test.ts, outside the mirror)
  // catalog_samples checks: a title of 1 to 80 characters and a summary of 1 to 200 (0001_schema.sql), or the migration fails
  it('every listed sample fits the title and summary limits of catalog_samples', () => {
    const files = readdirSync(join(root, 'samples')).filter((f) => /^index.*\.json$/.test(f))
    for (const f of files)
      for (const e of readJson(join(root, 'samples', f)) as { code: string; title: string; summary: string }[]) {
        expect([...e.title].length, `${e.code} title`).toBeLessThanOrEqual(80)
        expect([...e.summary].length, `${e.code} summary`).toBeLessThanOrEqual(200)
      }
  })
  it.each(['uk-windows-starter', 'uk-windows-starter-orders', 'uk-solar-starter', 'uk-solar-starter-orders', 'uk-solar-starter-dealers', 'uk-prefab-house-starter', 'en-prefab-house-starter'])(
    'the sample %s places every question in exactly one step',
    (code) => {
      const s = sample(code) as { features: { code: string }[]; numbers?: { code: string }[]; layout: { steps: { sections: { groups: { features: { feature?: string; number?: string }[] }[] }[] }[] } }
      const placed = s.layout.steps.flatMap((st) => st.sections.flatMap((se) => se.groups.flatMap((g) => g.features.map((f) => f.feature ?? f.number))))
      const all = [...s.features.map((f) => f.code), ...(s.numbers ?? []).map((n) => n.code)]
      expect([...placed].sort()).toEqual([...all].sort())
      expect(new Set(placed).size).toBe(placed.length)
    },
  )
  it('the drawing v3 sample places every question in exactly one step and carries only product_drawing', () => {
    const s = sample('uk-windows-starter-v3')
    expect(s.product_drawing).toMatchObject({ kind: 'window', gen: 3 })
    const placed = s.layout.steps.flatMap((st: Json) => st.sections.flatMap((se: Json) => se.groups.flatMap((g: Json) => g.features.map((f: Json) => f.feature ?? f.number))))
    const all = [...s.features.map((f: Json) => f.code), ...s.numbers.map((n: Json) => n.code)]
    expect([...placed].sort()).toEqual([...all].sort())
    expect(new Set(placed).size).toBe(placed.length)
    // every section has a shown width formula of its own (W6)
    for (let k = 1; k <= 6; k += 1) {
      expect(s.product_drawing.bindings[`s${k}_w`]).toEqual({ formula: `s${k}_w` })
      expect(s.formulas.find((f: Json) => f.code === `s${k}_w`).shown).toBe(true)
    }
  })
  it('the dealer sample is the solar starter plus price categories and lists, and nothing else', () => {
    const { price_categories, price_lists, ...rest } = sample('uk-solar-starter-dealers') as Record<string, Json>
    expect(rest).toEqual(sample('uk-solar-starter'))
    expect((price_lists as Json[]).length).toBe(2)
    expect((price_categories as Json[]).length).toBe(2)
  })
  it('the order samples are the starters plus a per-item quantity mode and an order section, and nothing else', () => {
    for (const [code, base] of [['uk-windows-starter-orders', 'uk-windows-starter'], ['uk-solar-starter-orders', 'uk-solar-starter']] as const) {
      const s = sample(code)
      const { quantity_mode, order_prices, layout: _layout, ...rest } = s
      // QA B-16: the order section charges installation and delivery, so the position no longer asks for them
      // (feature 045: the steps differ by those two questions; each sample places its own questions once, checked above)
      const { layout: _baseLayout, ...baseRest } = withoutQuestions(sample(base), ['installation', 'delivery'])
      expect(rest, `${code} differs from ${base} beyond the order section`).toEqual(baseRest)
      expect(quantity_mode).toBe('per_item')
      const prices = order_prices as Json[]
      expect(prices.length).toBeGreaterThanOrEqual(3)
      // every rate on a total reads a shown formula of the same sample; money is micro-minor-units as text for the currency of the sample
      const shown = new Set((s.formulas as Json[]).filter((f) => f.shown === true).map((f) => f.code))
      expect(new Set(prices.map((p) => p.code)).size).toBe(prices.length)
      for (const p of prices) {
        if (p.kind === 'rate_on_total') expect(shown.has(p.formula), `${code}.${p.code}`).toBe(true)
        if (p.kind === 'percent_of_subtotal') expect(p.bps).toBeGreaterThan(0)
        else expect(Object.keys(p.amounts as Json)).toEqual(['UAH'])
      }
      expect(prices.some((p) => p.kind === 'rate_on_total')).toBe(true)
      expect(prices.some((p) => p.kind === 'fixed')).toBe(true)
      expect(prices.some((p) => p.kind === 'percent_of_subtotal')).toBe(true)
    }
    // the existing samples are untouched (rule 145)
    expect('order_prices' in sample('uk-windows-starter') || 'quantity_mode' in sample('uk-windows-starter')).toBe(false)
    expect('order_prices' in sample('uk-solar-starter') || 'quantity_mode' in sample('uk-solar-starter')).toBe(false)
  })
  it('uk-windows-starter is realistic, Ukrainian UAH, 60-90 options, and exercises nested formulas, rules, rates and floor tier', () => {
    const s = sample('uk-windows-starter')
    expect(s.currencies).toEqual(['UAH'])
    expect(s.regions).toEqual(['UA'])
    const optionCount = (s.features as Json[]).reduce((acc, f) => acc + (f.options as Json[]).length, 0)
    expect(optionCount).toBeGreaterThanOrEqual(60)
    expect(optionCount).toBeLessThanOrEqual(90)
    expect((s.formulas as Json[]).some((f) => f.shown === true)).toBe(true)
    expect((s.formula_rules as Json[]).some((r) => (r.severity ?? 'error') === 'error')).toBe(true)
    expect((s.formula_rules as Json[]).some((r) => r.severity === 'warning')).toBe(true)
    expect((s.rate_prices as Json[]).length).toBeGreaterThan(0)
    expect((s.prices as Json[]).some((p) => p.kind === 'percent')).toBe(true)
    expect((s.prices as Json[]).some((p) => p.kind === 'tier_slab' && (p.quantity as Json)?.number === 'floor')).toBe(true)
  })
  it('uk-solar-starter is realistic, Ukrainian UAH, 80-120 options, and exercises nested formulas, rules and rates', () => {
    const s = sample('uk-solar-starter')
    expect(s.currencies).toEqual(['UAH'])
    expect(s.regions).toEqual(['UA'])
    const optionCount = (s.features as Json[]).reduce((acc, f) => acc + (f.options as Json[]).length, 0)
    expect(optionCount).toBeGreaterThanOrEqual(80)
    expect(optionCount).toBeLessThanOrEqual(120)
    expect((s.formulas as Json[]).some((f) => f.shown === true)).toBe(true)
    expect((s.formula_rules as Json[]).some((r) => (r.severity ?? 'error') === 'error')).toBe(true)
    expect((s.formula_rules as Json[]).some((r) => r.severity === 'warning')).toBe(true)
    expect((s.rate_prices as Json[]).length).toBeGreaterThan(0)
    expect((s.formula_prices as Json[]).length).toBeGreaterThan(0)
  })
  it('one is in Ukrainian with UAH; one uses quantities, number questions and a condition', () => {
    const uk = sample('uk-chairs')
    expect(uk.currencies).toEqual(['UAH'])
    expect(JSON.stringify(uk)).toMatch(/[А-Яа-яІіЇїЄєҐґ]/)
    const awning = sample('awning-builder')
    expect(awning.numbers.length).toBeGreaterThan(0)
    expect(awning.conditions.length).toBeGreaterThan(0)
    expect(awning.prices.some((p: Json) => p.kind.startsWith('tier') && !p.quantity)).toBe(true)
  })
})
