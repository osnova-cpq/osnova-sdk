import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseLink, toLink, type LinkState } from '@osnova-cpq/client/link'
import numbersDoc from '../../api-types/examples/catalog-document-numbers.json' with { type: 'json' }
import { API, CATALOG, KEY, QUOTES, mount, text, type Body, type Stack } from './helpers'

afterEach(() => {
  document.body.replaceChildren()
})

const CURRENT_VERSION = 'a'.repeat(32)
const PINNED_VERSION = 'b'.repeat(32)

const { visuals: _visuals, ...baseNumbersDoc } = numbersDoc as Record<string, unknown>
const multiDoc = {
  ...baseNumbersDoc,
  regions: [{ code: 'EU' }, { code: 'US' }],
  currencies: [
    { code: 'EUR', decimals: 2 },
    { code: 'USD', decimals: 2 },
  ],
}

function pinnedStack(): Stack {
  const s: Stack = { fetch: vi.fn(), evaluates: [], orders: [], quoteRequests: [], calls: [] }
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

  s.fetch.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    s.calls.push({ url, init })
    const path = new URL(url).pathname
    if (path.startsWith('/v1/catalog/current/')) return json({ catalog_id: CATALOG, version: CURRENT_VERSION })
    if (path === `/v1/catalog/${PINNED_VERSION}` || path === `/v1/catalog/${CURRENT_VERSION}`) return json(multiDoc)
    if (path === '/v1/evaluate') {
      const body = JSON.parse(String(init?.body)) as Body
      s.evaluates.push(body)
      const selections: [number, number][] = body.selections ?? []
      const multiPicked = selections.filter(([f]) => f === 2).map(([, o]) => o)
      const complete = [0, 1, 2].every((f) => selections.some(([sf]) => sf === f)) && (body.numbers ?? []).some(([n]: [number, number]) => n === 0)
      return json({
        v: 1,
        ruleset_version: body.ruleset_version,
        status: 'valid',
        complete,
        can_finalize: complete,
        domains: [
          [0, [0, 1]],
          [1, [2, 3]],
          [2, [4, 5, 6]],
          [3, [7, 8]],
        ],
        chosen: [[2, multiPicked]],
        defaults_applied: [],
        notices: { entries: [], truncated: false },
        nested: [],
        hidden: { features: [], numbers: [] },
        missing: { features: [], truncated: false },
        ...(complete ? { price: { currency: body.context.currency, lines: [[0, 123450]], total: 123450, recurring: [] } } : {}),
      })
    }
    return json({ error: 'NOT_FOUND', message: 'no' }, 404)
  })
  return s
}

describe('<osnova-configurator link="..."> round-trip', () => {
  it('round-trips v, s (single + multi), fin, n, cur, and reg from a toLink() query string', async () => {
    const input: LinkState = {
      version: PINNED_VERSION,
      selections: [
        [0, 1], // size = large (single_choice)
        [1, 2], // material = steel (single_choice)
        [2, 4], // extras = cover (multi_choice)
        [2, 5], // extras = strap (multi_choice)
      ],
      finished: [2], // extras finished
      numbers: [[0, 250]], // width = 250
      currency: 'USD',
      region: 'US',
      defaults: true,
      step: null,
      approval: null,
    }
    const query = toLink(input)
    expect(query).toContain(`v=${PINNED_VERSION}`)
    expect(query).toContain('fin=2')
    expect(query).toContain('n=0.250')
    expect(query).toContain('cur=USD')
    expect(query).toContain('reg=US')

    const s = pinnedStack()
    const el = await mount(s, { catalog: CATALOG, key: KEY, api: API, quotes: QUOTES, link: query })

    // Loaded the pinned version directly (not the current version's document), and notes a newer version is available
    expect(s.calls.some((c) => new URL(c.url).pathname === `/v1/catalog/${PINNED_VERSION}`)).toBe(true)
    expect(s.calls.some((c) => new URL(c.url).pathname === `/v1/catalog/${CURRENT_VERSION}`)).toBe(false)
    expect(text(el)).toContain('A newer version of this catalog was published.')

    // First /v1/evaluate request carries all fields from the link
    expect(s.evaluates).toHaveLength(1)
    const req = s.evaluates[0]!
    expect(req.ruleset_version).toBe(PINNED_VERSION)
    expect(req.context).toEqual({ region: 'US', currency: 'USD' })
    expect(req.selections).toEqual(
      expect.arrayContaining([
        [0, 1],
        [1, 2],
        [2, 4],
        [2, 5],
      ]),
    )
    expect(req.finished).toEqual([2])
    expect(req.numbers).toEqual([[0, 250]])

    // Hydrated configuration and re-serialized currentLink preserve v, s, fin, n, cur, reg
    expect(el.configuration?.rulesetVersion).toBe(PINNED_VERSION)
    expect(el.configuration?.complete).toBe(true)
    const parsed = parseLink(el.currentLink)
    expect(parsed.notices).toEqual([])
    expect(parsed.state.version).toBe(PINNED_VERSION)
    expect(parsed.state.selections).toEqual(
      expect.arrayContaining([
        [0, 1],
        [1, 2],
        [2, 4],
        [2, 5],
      ]),
    )
    expect(parsed.state.finished).toEqual([2])
    expect(parsed.state.numbers).toContainEqual([0, 250])
    expect(parsed.state.currency).toBe('USD')
    expect(parsed.state.region).toBe('US')
  })
})

describe('<osnova-configurator link="..."> with d=1 (feature 044)', () => {
  const state = (over: Partial<LinkState>): LinkState => ({
    version: PINNED_VERSION,
    selections: [
      [0, 1],
      [1, 2],
    ],
    finished: [],
    numbers: [[0, 250]],
    currency: 'USD',
    region: 'US',
    defaults: true,
    step: null,
    approval: null,
    ...over,
  })

  it('never refills a question the link left without an answer, and writes d=1 back', async () => {
    const s = pinnedStack()
    const el = await mount(s, { catalog: CATALOG, key: KEY, api: API, quotes: QUOTES, link: toLink(state({})) })
    const req = s.evaluates[0]!
    expect(req.fill_defaults).toBe(true)
    expect(req.left_empty).toEqual([2, 3])
    expect(req.apply_defaults).toBeUndefined()
    expect(parseLink(el.currentLink).state.defaults).toBe(true)
  })

  it('has every default filled for a link without d=1 and for a link of another version', async () => {
    const plain = pinnedStack()
    await mount(plain, { catalog: CATALOG, key: KEY, api: API, quotes: QUOTES, link: toLink(state({ defaults: false })) })
    expect(plain.evaluates[0]!.fill_defaults).toBe(true)
    expect(plain.evaluates[0]!.left_empty).toEqual([])

    const other = pinnedStack()
    await mount(other, { catalog: CATALOG, key: KEY, api: API, quotes: QUOTES, link: toLink(state({ version: 'c'.repeat(32) })) })
    expect(other.evaluates[0]!.fill_defaults).toBe(true)
    expect(other.evaluates[0]!.left_empty).toEqual([])
  })
})
