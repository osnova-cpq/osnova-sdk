// @vitest-environment jsdom
// A6: Link notices, dropped choices, pinned-gone fallback, and newer-version switch banner (EN & UK).
import { afterEach, describe, expect, it, vi } from 'vitest'
import doc from '../../api-types/examples/catalog-document.json' with { type: 'json' }
import { $, click, mount, settle, text, type Body, type Stack } from './helpers'

const CATALOG_ID = 'c0000000-0000-4000-8000-000000000001'
const V1 = 'a'.repeat(32)
const V2 = 'b'.repeat(32)

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

// V2 swaps size options, removes option 'plastic' (material idx 1), and keeps 'steel' (idx 2).
const V2_DOC = {
  ...doc,
  options: [
    { idx: 0, feature_idx: 0, code: 'large', name: 'Large', image: null },
    { idx: 1, feature_idx: 0, code: 'small', name: 'Small', image: null },
    { idx: 2, feature_idx: 1, code: 'steel', name: 'Steel', image: null },
    { idx: 4, feature_idx: 2, code: 'cover', name: 'Cover', image: null },
    { idx: 5, feature_idx: 2, code: 'strap', name: 'Strap', image: null },
    { idx: 6, feature_idx: 2, code: 'lamp', name: 'Lamp', image: null },
    { idx: 7, feature_idx: 3, code: 'off', name: 'No', image: null },
    { idx: 8, feature_idx: 3, code: 'on', name: 'Yes', image: null },
  ],
  features: doc.features.map((f) =>
    f.idx === 1 ? { ...f, options: [2] } : f,
  ),
}

function versionedStack(opts: {
  current?: string
  docs?: Record<string, unknown>
  failFetch?: (version: string) => Response | null
} = {}): Stack {
  const current = opts.current ?? V2
  const docs = opts.docs ?? { [V1]: doc, [V2]: V2_DOC }
  const s: Stack = { fetch: vi.fn(), evaluates: [], orders: [], quoteRequests: [], calls: [] }
  s.fetch.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    s.calls.push({ url, init })
    const path = new URL(url).pathname
    if (path.startsWith('/v1/catalog/current/')) return json({ catalog_id: CATALOG_ID, version: current })
    const m = /^\/v1\/catalog\/([0-9a-f]{32})$/.exec(path)
    if (m) {
      const ver = m[1] as string
      const forced = opts.failFetch?.(ver)
      if (forced) return forced
      return docs[ver] ? json(docs[ver]) : json({ error: 'UNKNOWN_RULESET', message: 'gone' }, 404)
    }
    if (path === '/v1/evaluate') {
      const body = JSON.parse(String(init?.body)) as Body
      s.evaluates.push(body)
      return json({
        v: 1,
        ruleset_version: body.ruleset_version,
        status: 'valid',
        complete: false,
        can_finalize: false,
        domains: body.ruleset_version === V2
          ? [[0, [0, 1]], [1, [2]], [2, [4, 5, 6]], [3, [7, 8]]]
          : [[0, [0, 1]], [1, [2, 3]], [2, [4, 5, 6]], [3, [7, 8]]],
        chosen: [[2, []]],
        defaults_applied: [],
        notices: { entries: [], truncated: false },
        nested: [],
        hidden: { features: [], numbers: [] },
        missing: { features: [], truncated: false },
      })
    }
    return json({ error: 'NOT_FOUND', message: 'no' }, 404)
  })
  return s
}

afterEach(() => {
  document.body.replaceChildren()
})

describe('<osnova-configurator> link notices and newer-version switch (A6)', () => {
  it('renders all parseLink notices in EN and switches to UK on locale change', async () => {
    const s = versionedStack({ current: V1, docs: { [V1]: doc } })
    const badLink = 'v=bad&s=oops&fin=nope&n=badnum&cur=bad!&reg=bad!&st=bad!step&ar=bad!'
    const el = await mount(s, { catalog: CATALOG_ID, link: badLink, locale: 'en' })
    const en = text(el)
    expect(en).toContain('The version in the link was not valid and was ignored.')
    expect(en).toContain('Some choices in the link were not valid and were ignored.')
    expect(en).toContain('Some finished sets in the link were ignored.')
    expect(en).toContain('Some numbers in the link were not valid and were ignored.')
    expect(en).toContain('The currency in the link was ignored.')
    expect(en).toContain('The region in the link was ignored.')
    expect(en).toContain('The step in the link was not valid and was ignored.')
    expect(en).toContain('The approval reference in the link was ignored.')
    // Non-error link notices use role=status, never role=alert
    expect($(el, '[role=alert]')).toBeNull()

    el.setAttribute('locale', 'uk')
    await settle()
    const uk = text(el)
    expect(uk).toContain('Версія в посиланні некоректна, її пропущено.')
    expect(uk).toContain('Деякі відповіді в посиланні некоректні, їх пропущено.')
    expect(uk).toContain('Деякі завершені набори в посиланні пропущено.')
    expect(uk).toContain('Деякі числа в посиланні некоректні, їх пропущено.')
    expect(uk).toContain('Валюту з посилання пропущено.')
    expect(uk).toContain('Регіон із посилання пропущено.')
    expect(uk).toContain('Крок у посиланні некоректний, його пропущено.')
    expect(uk).toContain('Посилання на погодження пропущено.')
  })

  it('shows dropped-choices banner when a link index does not exist in the catalog', async () => {
    const s = versionedStack({ current: V1, docs: { [V1]: doc } })
    const el = await mount(s, { catalog: CATALOG_ID, link: `v=${V1}&s=0.99&n=99.10`, locale: 'en' })
    expect(text(el)).toContain('Some choices in the link do not exist in this version of the catalog and were removed.')
    el.setAttribute('locale', 'uk')
    await settle()
    expect(text(el)).toContain('Деяких виборів із посилання немає в цій версії каталогу, тож їх вилучено.')
  })

  it('falls back to current version on 404 pinned version and shows pinned-gone, prices-changed, and dropped banners', async () => {
    const s = versionedStack({ current: V2, docs: { [V2]: doc } })
    const el = await mount(s, { catalog: CATALOG_ID, link: `v=${V1}&s=0.0`, locale: 'en' })
    const t = text(el)
    expect(t).toContain('The version in the link is no longer available. Showing the current version.')
    expect(t).toContain('Prices may have changed in the newest version of the catalog.')
    expect(t).toContain('Some choices in the link do not exist in this version of the catalog and were removed.')
    expect(s.evaluates.at(-1)?.ruleset_version).toBe(V2)
  })

  it('shows newer-version banner and rebases answers by code on switch (keeping surviving, dropping removed)', async () => {
    const s = versionedStack()
    // On V1: size=0 (small), material=3 (plastic — removed in V2)
    const el = await mount(s, { catalog: CATALOG_ID, link: `v=${V1}&s=0.0,1.3`, locale: 'en' })
    expect(text(el)).toContain('A newer version of this catalog was published.')
    expect(text(el)).toContain('Switch to the newest version')
    expect(s.evaluates[0]?.ruleset_version).toBe(V1)

    click($(el, '[data-focus="switch-version"]')!)
    await settle(40)

    const last = s.evaluates.at(-1)!
    expect(last.ruleset_version).toBe(V2)
    // In V2, 'small' moved from option idx 0 -> 1; 'plastic' was removed and dropped
    expect(last.selections).toEqual([[0, 1]])
    const t = text(el)
    expect(t).not.toContain('A newer version of this catalog was published.')
    expect(t).toContain('Prices may have changed in the newest version of the catalog.')
    expect(t).toContain('Some choices in the link do not exist in this version of the catalog and were removed.')
  })

  it('shows switch-failed alert and keeps choices when fetching the newest version fails', async () => {
    let failV2 = false
    const s = versionedStack({
      failFetch: (ver) => (ver === V2 && failV2 ? json({ error: 'UNKNOWN_RULESET', message: 'boom' }, 404) : null),
    })
    const el = await mount(s, { catalog: CATALOG_ID, link: `v=${V1}&s=0.0`, locale: 'en' })
    failV2 = true
    click($(el, '[data-focus="switch-version"]')!)
    await settle(40)
    expect($(el, '[role=alert]')?.textContent).toContain('The newest version could not be opened. Your choices are kept.')
    expect(s.evaluates.at(-1)?.ruleset_version).toBe(V1)
    expect(s.evaluates.at(-1)?.selections).toEqual([[0, 0]])
  })
})
