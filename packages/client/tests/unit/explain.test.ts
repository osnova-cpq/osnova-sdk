// `explainAnswered`. The scripted engine answers as the real one does for the en-chairs sample with a default extra
// (cushion): no reasons inside a decided question, `alternatives_for` for single choices only, and "Bar excludes Wheels".
import { describe, expect, it } from 'vitest'
import { Catalog } from '../../src/catalog'
import { Session, type SessionOptions } from '../../src/session'
import type { Transport } from '../../src/transport'

const feature = (idx: number, code: string, kind: string, options: number[], max_select: number | null = null) => ({
  idx, code, name: code, kind, options, min_select: null, max_select, default_options: [], visible_when: null,
})
const option = (idx: number, feature_idx: number, code: string) => ({ idx, feature_idx, code, name: code, image: null })
const catalog = new Catalog(
  {
    schema_version: 1,
    features: [feature(0, 'model', 'single_choice', [0, 1, 2]), feature(1, 'extras', 'multi_choice', [3, 4, 5], 2)],
    options: [
      option(0, 0, 'classic'), option(1, 0, 'office'), option(2, 0, 'bar'),
      option(3, 1, 'armrests'), option(4, 1, 'wheels'), option(5, 1, 'cushion'),
    ],
    numbers: [], texts: [], rules: [], price_lines: [], parts: [], regions: [{ code: 'UA' }],
    currencies: [{ code: 'UAH', decimals: 2 }], questions: [],
  } as any,
  'rv',
  'http://api.test',
)

/** Selections only: model (default classic) and extras (default cushion), with the one rule "bar excludes wheels". */
function engine(request: any) {
  const picked = (f: number) => request.selections.filter(([g]: number[]) => g === f).map(([, o]: number[]) => o)
  const done = (f: number) => request.finished?.includes(f) ?? false
  const applied: number[][] = []
  const model = picked(0)[0] ?? (request.apply_defaults && !picked(1).includes(4) ? 0 : undefined)
  if (model !== undefined && !picked(0).length) applied.push([0, model])
  let extras: number[] = picked(1)
  let closed = done(1)
  if (!closed && !extras.length && request.apply_defaults) {
    extras = [5]
    closed = true
    applied.push([1, 5])
  }
  const bar = model === 2
  const open = [3, 4, 5].filter((o) => extras.includes(o) || (!(o === 4 && bar) && extras.length < 2))
  const entries: object[] = []
  const excluded = { reason: 'EXCLUDED_BY_SELECTION', rule: 0 }
  if (!closed && bar) entries.push({ feature: 1, option: 4, by_feature: 0, by_option: 2, ...excluded })
  const wheelsRefuseBar = { feature: 0, option: 2, by_feature: 1, by_option: 4, ...excluded }
  if (model === undefined && picked(1).includes(4)) entries.push(wheelsRefuseBar)
  return {
    v: 1, ruleset_version: 'rv', status: 'valid', complete: true, can_finalize: true,
    defaults_applied: applied,
    domains: [[0, model === undefined ? [0, 1] : [model]], [1, closed ? extras : open]],
    why: { entries, truncated: false },
    notices: { entries: [], truncated: false },
    ...(request.alternatives_for
      ? {
          alternatives: request.alternatives_for.map((f: number) => ({
            feature: f, domain: [0, 1], entries: picked(1).includes(4) ? [wheelsRefuseBar] : [], truncated: false,
          })),
        }
      : {}),
  }
}

function open(options: Partial<SessionOptions> = {}, reply: (request: any) => any = engine) {
  const requests: any[] = []
  const transport = {
    post: async (_: string, request: any) => {
      requests.push(request)
      return reply(request)
    },
  } as unknown as Transport
  const session = new Session(catalog, transport, {
    region: 'UA', currency: 'UAH', applyDefaults: true, want: ['domains', 'why', 'price'], explainAnswered: true, ...options,
  })
  return { session, requests }
}

describe('explainAnswered', () => {
  it('says why an option of a defaulted multiple choice cannot be ticked', async () => {
    const { session, requests } = open()
    const c = await session.answer({ model: 'bar' })
    const wheels = c.features['extras']!.options['wheels']!
    expect(wheels.state).toBe('unavailable')
    expect(wheels.reasons).toMatchObject([{ kind: 'EXCLUDED_BY_SELECTION', byOption: 'bar' }])
    expect(c.features['extras']!.options['armrests']!.reasons).toEqual([])
    expect(c.features['model']!.options['classic']!.reasons).toEqual([])
    // the follow-up holds the buyer's answer and the shown tick, fills no defaults and asks for no price
    const probe = requests.find((r) => r.selections.some(([f]: number[]) => f === 1))
    expect(probe).toMatchObject({ selections: [[0, 2], [1, 5]], want: ['domains', 'why'] })
    expect(probe.apply_defaults).toBeUndefined()
  })

  it('says why after the question is finished, with nothing ticked', async () => {
    const { session } = open()
    await session.answer({ model: 'bar', extras: [] })
    const c = await session.finish('extras')
    expect(c.features['extras']!.options['wheels']!.reasons).toHaveLength(1)
    expect(c.features['extras']!.options['cushion']!.reasons).toEqual([])
  })

  it('says why for a single choice, whether a default or the buyer filled it', async () => {
    const { session } = open()
    const byDefault = await session.answer({ extras: ['wheels'] })
    expect(byDefault.features['model']!.options['bar']!.reasons).toMatchObject([{ byOption: 'wheels' }])
    const own = await session.answer({ model: 'classic' })
    expect(own.features['model']!.options['bar']!.reasons).toMatchObject([{ byOption: 'wheels' }])
    expect(own.features['model']!.options['office']!.reasons).toEqual([])
  })

  it('sends nothing more without the option or without why', async () => {
    for (const options of [{ explainAnswered: false }, { want: ['domains', 'price'] as const }]) {
      const { session, requests } = open(options as Partial<SessionOptions>)
      await session.answer({ model: 'bar' })
      expect(requests).toHaveLength(1)
    }
  })

  it('names at most twelve single choices in one request', async () => {
    const many = new Catalog(
      {
        ...catalog.document,
        features: Array.from({ length: 13 }, (_, i) => feature(i, 'q' + i, 'single_choice', [i * 2, i * 2 + 1])),
        options: Array.from({ length: 26 }, (_, i) => option(i, i >> 1, 'o' + i)),
      } as any,
      'rv',
      'http://api.test',
    )
    const requests: any[] = []
    const transport = {
      post: async (_: string, request: any) => {
        requests.push(request)
        return { ...engine({ selections: [] }), domains: request.selections.map(([f, o]: number[]) => [f, [o]]), defaults_applied: [] }
      },
    } as unknown as Transport
    const session = new Session(many, transport, { region: 'UA', currency: 'UAH', want: ['domains', 'why'], explainAnswered: true })
    await session.answer(Object.fromEntries(Array.from({ length: 13 }, (_, i) => ['q' + i, 'o' + i * 2])))
    expect(requests.slice(1).map((r) => r.alternatives_for.length)).toEqual([12, 1])
  })

  it('delivers the reply when a follow-up fails', async () => {
    let calls = 0
    const { session } = open({}, (request) => {
      if (calls++) throw new Error('network down')
      return engine(request)
    })
    const c = await session.answer({ model: 'bar' })
    expect(c.features['extras']!.options['wheels']).toMatchObject({ state: 'unavailable', reasons: [] })
  })

  it('does not deliver a configuration that a newer answer replaced', async () => {
    let release!: () => void
    const held = new Promise<void>((done) => (release = done))
    let calls = 0
    const { session } = open({}, async (request) => {
      if (calls++ === 1) await held // the first answer's first follow-up
      return engine(request)
    })
    const seen: string[] = []
    session.subscribe((c) => seen.push(c.features['model']!.selected.join()))
    const first = session.answer({ model: 'bar' })
    await new Promise((done) => setTimeout(done, 0))
    const second = session.answer({ model: 'office' })
    await second
    release()
    await first
    expect(seen).toEqual(['office'])
  })
})
