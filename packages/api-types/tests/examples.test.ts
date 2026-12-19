// T071/T072/T074: the example consumers compile strictly, behave, and break when a contract value is unhandled;
// every capability reserved for later has a typed, empty place.
import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { configure, describeSeverity } from '../examples/consumer-ts/consumer'
import { buildQuestions, buildRequest, toSelections, toState } from '../examples/jev-choice/jev-choice'
import Ajv2020 from 'ajv/dist/2020.js'
import { catalogId, parseCatalogDocument, parseEvaluateResponse, rulesetVersion } from '../src'
import { examplesDir, readJson, root, schemaFiles, schemasDir, readSchema, registerKeywords } from './load'

const doc = (() => {
  const parsed = parseCatalogDocument(readJson(join(examplesDir, 'catalog-document.json')))
  if (!parsed.ok) throw new Error(parsed.issues.join())
  return parsed.value
})()
const VERSION = '9f2c4e1ab07d3c58e61f0a2b4d7c9e13'
const CATALOG = '3f2c4e1a-b07d-4c58-a61f-0a2b4d7c9e13'

function makeRequestValidator() {
  const ajv = new Ajv2020({ strict: true, allErrors: true })
  registerKeywords(ajv)
  for (const f of schemaFiles()) ajv.addSchema(readSchema(join(schemasDir, f)), f)
  return ajv.getSchema('evaluate-request.schema.json')!
}

function fakeApi(handlers: Record<string, () => Response>): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const path = new URL(String(input)).pathname
    const h = handlers[path]
    return h ? h() : new Response(JSON.stringify({ error: 'MALFORMED_REQUEST', field: 'path' }), { status: 404 })
  }) as typeof fetch
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

describe('consumer-ts', () => {
  const pointer = { catalog_id: CATALOG, version: VERSION, published_at: '2026-11-07T12:00:00Z' }
  const valid = readJson(join(examplesDir, 'evaluate-valid-why.json'))

  it('walks pointer, document and evaluate, and reports notices with their catalog message', async () => {
    const api = fakeApi({
      [`/v1/catalog/current/${CATALOG}`]: () => json(pointer),
      [`/v1/catalog/${VERSION}`]: () => json(readJson(join(examplesDir, 'catalog-document.json'))),
      '/v1/evaluate': () => json(valid),
    })
    const s = await configure('https://api.test', catalogId(CATALOG), api)
    expect(s.kind).toBe('ready')
    if (s.kind === 'ready') {
      expect(s.canFinalize).toBe(false)
      expect(s.notices).toEqual([{ severity: 'warning', text: 'Large with plastic delays shipping by two weeks.' }])
    }
  })

  it('turns an invalid reply into readable reasons', async () => {
    const api = fakeApi({
      [`/v1/catalog/current/${CATALOG}`]: () => json(pointer),
      [`/v1/catalog/${VERSION}`]: () => json(readJson(join(examplesDir, 'catalog-document.json'))),
      '/v1/evaluate': () => json(readJson(join(examplesDir, 'evaluate-invalid.json'))),
    })
    const s = await configure('https://api.test', catalogId(CATALOG), api)
    expect(s.kind).toBe('blocked')
  })

  it('reports each failure kind instead of throwing', async () => {
    const missing = await configure('https://api.test', catalogId(CATALOG), fakeApi({ [`/v1/catalog/current/${CATALOG}`]: () => json({ error: 'NO_CURRENT_VERSION' }, 404) }))
    expect(missing).toEqual({ kind: 'failed', why: 'the API answered 404: NO_CURRENT_VERSION' })
    const bad = await configure('https://api.test', catalogId(CATALOG), fakeApi({ [`/v1/catalog/current/${CATALOG}`]: () => json({ nonsense: true }) }))
    expect(bad.kind === 'failed' && bad.why).toMatch(/did not match the published contract/)
    const down = await configure('https://api.test', catalogId(CATALOG), (() => Promise.reject(new Error('offline'))) as typeof fetch)
    expect(down).toEqual({ kind: 'failed', why: 'could not reach the API: offline' })
  })

  it('describes every severity', () => {
    expect(['error', 'warning', 'info'].map((s) => describeSeverity(s as 'error'))).toHaveLength(3)
  })

  it('keeps compiling when a severity case is left out: the default branch takes it (open list, feature 027)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'consumer-'))
    for (const d of ['src', 'examples']) cpSync(join(root, d), join(dir, d), { recursive: true })
    const file = join(dir, 'examples/consumer-ts/consumer.ts')
    const source = readFileSync(file, 'utf8')
    const broken = source.replace("    case 'info':\n      return 'informs'\n", '')
    expect(broken).not.toBe(source)
    writeFileSync(file, broken)
    execFileSync('ln', ['-s', join(root, '../../node_modules'), join(dir, 'node_modules')])
    expect(() =>
      execFileSync(join(root, '../../node_modules/.bin/tsc'), ['--noEmit', '--strict', '--exactOptionalPropertyTypes', '--module', 'esnext', '--moduleResolution', 'bundler', '--target', 'es2022', '--skipLibCheck', '--allowJs', '--types', 'node', 'examples/consumer-ts/consumer.ts'], { cwd: dir, encoding: 'utf8', stdio: 'pipe' }),
    ).not.toThrow()
  }, 60_000)
})

const sha = (c: string) => doc.options.find((o) => o.code === c)?.image?.sha256
const LARGE = sha('large')
const COVER = sha('cover')

describe('jev-choice', () => {
  it('builds one question per feature, typed by kind, with exactly the feature options and the defaults as initial answers', () => {
    const q = buildQuestions(doc)
    expect(q.map((x) => [x.id, x.kind])).toEqual([
      ['size', 'choice'],
      ['material', 'choice'],
      ['extras', 'multi'],
      ['gift', 'checkbox'],
    ])
    expect(q[0]).toEqual({
      kind: 'choice',
      id: 'size',
      prompt: 'Size',
      answers: [
        { value: 'small', label: 'Small', imageSha256: null, imageAlt: null },
        { value: 'large', label: 'Large', imageSha256: LARGE, imageAlt: 'The large model, seen from the side' },
      ],
      initial: 'small',
    })
    expect((q[1] as { initial: string | null }).initial).toBe('steel')
  })

  it('a multi question carries its limits, its default set and its images with alternative text', () => {
    const extras = buildQuestions(doc)[2]
    expect(extras).toMatchObject({ kind: 'multi', id: 'extras', min: 1, max: 2, initial: ['cover'] })
    if (extras?.kind !== 'multi') throw new Error('extras is a multi question')
    expect(extras.answers.map((a) => a.value)).toEqual(['cover', 'strap', 'lamp'])
    expect(extras.answers[0]).toMatchObject({ imageSha256: COVER, imageAlt: 'A grey padded cover' })
    for (const a of extras.answers) expect(a.imageSha256 === null).toBe(a.imageAlt === null)
  })

  it('a checkbox is a yes/no question that starts as the catalog says', () => {
    const gift = buildQuestions(doc)[3]
    expect(gift).toEqual({ kind: 'checkbox', id: 'gift', prompt: 'Gift wrap', initial: false })
  })

  it('maps answers to selections and refuses answers outside the catalog', () => {
    const ok = toSelections(doc, { size: 'large', material: 'plastic' })
    expect(ok).toEqual({ ok: true, selections: [[0, 1], [1, 3]], finished: [] })
    expect(toSelections(doc, { size: 'huge' })).toEqual({ ok: false, problem: '"huge" is not an answer of size' })
    expect(toSelections(doc, { colour: 'red' })).toEqual({ ok: false, problem: 'unknown question: colour' })
  })

  it('maps several answers of one question to several selections and finishes the question', () => {
    expect(toSelections(doc, { extras: ['cover', 'lamp'] })).toEqual({ ok: true, selections: [[2, 4], [2, 6]], finished: [2] })
    expect(toSelections(doc, { extras: [] })).toEqual({ ok: true, selections: [], finished: [2] })
    expect(toSelections(doc, { extras: ['wings'] })).toEqual({ ok: false, problem: '"wings" is not an answer of extras' })
    expect(toSelections(doc, { size: ['small', 'large'] })).toEqual({ ok: false, problem: 'size takes one answer' })
  })

  it('maps a tick to the on option and no tick to the off option', () => {
    expect(toSelections(doc, { gift: true })).toEqual({ ok: true, selections: [[3, 8]], finished: [] })
    expect(toSelections(doc, { gift: false })).toEqual({ ok: true, selections: [[3, 7]], finished: [] })
    expect(toSelections(doc, { size: true })).toEqual({ ok: false, problem: 'size is not a checkbox' })
  })

  it('builds requests that pass the request schema, with finished only when something is finished', () => {
    const sel = toSelections(doc, { size: 'large', extras: ['cover'] })
    if (!sel.ok) throw new Error(sel.problem)
    const req = buildRequest(rulesetVersion(VERSION), sel.selections, sel.finished)
    expect(req.apply_defaults).toBe(true)
    expect(req.selections).toEqual([[0, 1], [2, 4]])
    expect(req.finished).toEqual([2])
    const only = toSelections(doc, { size: 'large' })
    if (!only.ok) throw new Error(only.problem)
    const plain = buildRequest(rulesetVersion(VERSION), only.selections)
    expect('finished' in plain).toBe(false)
    const validate = makeRequestValidator()
    expect(validate(req), JSON.stringify(validate.errors)).toBe(true)
    expect(validate(plain)).toBe(true)
  })

  it('maps conflicts to blocking state and notices to advisory state', () => {
    const invalid = parseEvaluateResponse(readJson(join(examplesDir, 'evaluate-invalid.json')))
    const valid = parseEvaluateResponse(readJson(join(examplesDir, 'evaluate-valid-why.json')))
    if (!invalid.ok || !valid.ok) throw new Error('examples must validate')
    expect(toState(doc, invalid.value).kind).toBe('blocked')
    const open = toState(doc, valid.value)
    expect(open.kind).toBe('open')
    if (open.kind === 'open') {
      expect(open.canFinalize).toBe(false)
      expect(open.advisories).toEqual([{ severity: 'warning', text: 'Large with plastic delays shipping by two weeks.' }])
    }
  })

  it('shows a multi answer as chosen and a reached maximum as no more answers', () => {
    const reply = parseEvaluateResponse(readJson(join(examplesDir, 'evaluate-valid-multi.json')))
    if (!reply.ok) throw new Error(reply.issues.join())
    const state = toState(doc, reply.value)
    if (state.kind !== 'open') throw new Error('open expected')
    expect(state.chosen).toEqual({ extras: ['cover', 'strap'] })
    expect(state.allowed['extras']).toEqual(['cover', 'strap'])
    expect(state.allowed['gift']).toEqual(['off'])
  })

  it('names the limit that blocks a combination', () => {
    const reply = parseEvaluateResponse(readJson(join(examplesDir, 'evaluate-invalid-limit.json')))
    if (!reply.ok) throw new Error(reply.issues.join())
    expect(toState(doc, reply.value)).toEqual({
      kind: 'blocked',
      messages: ['Cannot combine Extras = Cover and Extras = Strap and Extras = Lamp (the allowed number of choices of Extras)'],
    })
  })

  it('consumer-ts lists every chosen member of a set', async () => {
    const api = fakeApi({
      [`/v1/catalog/current/${CATALOG}`]: () => json({ catalog_id: CATALOG, version: VERSION, published_at: '2026-11-07T12:00:00Z' }),
      [`/v1/catalog/${VERSION}`]: () => json(readJson(join(examplesDir, 'catalog-document.json'))),
      '/v1/evaluate': () => json(readJson(join(examplesDir, 'evaluate-valid-multi.json'))),
    })
    const summary = await configure('https://api.example.com', catalogId(CATALOG), api)
    expect(summary).toMatchObject({ kind: 'ready', chosen: ['Size: Large', 'Material: Steel', 'Gift wrap: No', 'Extras: Cover + Strap'] })
  })

  it('consumer-ts mentions the limit of a blocked set', async () => {
    const api = fakeApi({
      [`/v1/catalog/current/${CATALOG}`]: () => json({ catalog_id: CATALOG, version: VERSION, published_at: '2026-11-07T12:00:00Z' }),
      [`/v1/catalog/${VERSION}`]: () => json(readJson(join(examplesDir, 'catalog-document.json'))),
      '/v1/evaluate': () => json(readJson(join(examplesDir, 'evaluate-invalid-limit.json'))),
    })
    const summary = await configure('https://api.example.com', catalogId(CATALOG), api)
    expect(summary).toEqual({
      kind: 'blocked',
      version: VERSION,
      reasons: ['these cannot be combined: Extras = Cover + Extras = Strap + Extras = Lamp (limits of Extras)'],
    })
  })
})

describe('reserved structures (FR-052, SC-013)', () => {
  const schema = readJson(join(schemasDir, 'catalog-document.schema.json')) as {
    properties: Record<string, unknown>
    $defs: Record<string, { properties: Record<string, unknown> }>
  }
  const response = readJson(join(schemasDir, 'evaluate-response.schema.json')) as { $defs: Record<string, { properties: Record<string, unknown> }> }

  it('has a typed place for every capability that is not implemented yet', () => {
    const feature = schema.$defs['Feature']!.properties
    for (const k of ['visible_when', 'group', 'min_select', 'max_select', 'input', 'ranges', 'default_options', 'ext']) expect(feature, k).toHaveProperty(k)
    expect(schema.$defs['Option']!.properties).toHaveProperty('bundle')
    expect(schema.$defs['Option']!.properties).toHaveProperty('image')
    for (const k of ['billing', 'period', 'tiers']) expect(schema.$defs['PriceLine']!.properties, k).toHaveProperty(k)
    expect(schema.properties).toHaveProperty('questions')
    expect(response.$defs['ValidReply']!.properties).toHaveProperty('nested')
    expect(response.$defs['Price']!.properties).toHaveProperty('recurring')
  })

  it('the compiled example fills only the empty values', () => {
    const f = doc.features[0]!
    expect([f.visible_when, f.group, f.min_select, f.max_select, f.input]).toEqual([null, null, null, null, null])
    expect(f.ranges).toEqual([])
    expect(doc.options.every((o) => o.bundle === null)).toBe(true)
    expect(doc.price_lines.every((p) => p.billing === 'one_time' && p.period === null && p.tiers.length === 0)).toBe(true)
    expect(doc.questions).toEqual([])
  })

  it('accepts later content in those places without a schema change', () => {
    const filled = structuredClone(readJson(join(examplesDir, 'catalog-document.json'))) as Record<string, any>
    filled['features'][0]['visible_when'] = { feature_idx: 1, options: [2] }
    filled['features'][0]['group'] = 'Basics'
    filled['options'][0]['bundle'] = { catalog_id: CATALOG, min_quantity: 1, max_quantity: 4 }
    filled['price_lines'][0]['billing'] = 'recurring'
    filled['price_lines'][0]['period'] = 'month'
    filled['price_lines'][0]['tiers'] = [{ from_quantity: 1, to_quantity: 9 }, { from_quantity: 10, to_quantity: null }]
    filled['questions'] = [{ idx: 0, code: 'use', name: 'How will you use it?', answers: [{ code: 'home', name: 'At home', selects: [[0, 0]] }] }]
    filled['ext'] = { 'acme:region-note': 'x' }
    const parsed = parseCatalogDocument(filled)
    expect(parsed.ok, JSON.stringify(parsed)).toBe(true)
  })
})
