// A scripted stack for the element's tests: a `fetch` that answers the pointer, the catalog document, evaluate and quote-request
// calls. The replies are fixtures chosen by the test (which options are unavailable, when the price appears): the element under
// test must show exactly what they say and compute nothing of its own.
import doc from '../../api-types/examples/catalog-document.json' with { type: 'json' }
import { vi } from 'vitest'

export const CATALOG = 'c0000000-0000-4000-8000-000000000001'
export const VERSION = 'a'.repeat(32)
export const API = 'https://api.example.test'
export const QUOTES = 'https://quotes.example.test'
export const KEY = 'osn_pk_test123'

export type Body = Record<string, any>
export interface Stack {
  fetch: ReturnType<typeof vi.fn>
  evaluates: Body[]
  orders: Body[]
  quoteRequests: { body: Body; headers: Headers }[]
  calls: { url: string; init: RequestInit | undefined }[]
}

export interface StackOptions {
  document?: any
  /** Builds the evaluate reply from the request; the default is `defaultReply`. */
  reply?: (req: Body) => Body
  quote?: (body: Body) => Response
  /** Answers evaluate with this instead of a reply (an error response). */
  evaluateResponse?: (body: Body) => Response | null
  assets?: Record<string, Uint8Array>
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })

/** Fixture rules: small excludes plastic (with a reason), plastic hides gift, price shows once size, material and an extra are chosen. */
export function defaultReply(req: Body): Body {
  const picked = new Set<number>((req.selections ?? []).map((s: [number, number]) => s[1]))
  const missing = [0, 1, 2].filter((f) => !(req.selections ?? []).some((s: [number, number]) => s[0] === f))
  const complete = missing.length === 0
  const domains: [number, number[]][] = [[0, [0, 1]], [1, picked.has(0) ? [2] : [2, 3]], [2, [4, 5, 6]], [3, [7, 8]]]
  return {
    v: 1,
    ruleset_version: VERSION,
    status: 'valid',
    complete,
    can_finalize: complete,
    domains,
    chosen: [[2, (req.selections ?? []).filter((s: [number, number]) => s[0] === 2).map((s: [number, number]) => s[1])]],
    defaults_applied: [],
    notices: { entries: [], truncated: false },
    nested: [],
    ...(picked.has(0) ? { why: { entries: [{ feature: 1, option: 3, reason: 'EXCLUDED_BY_SELECTION', by_feature: 0, by_option: 0, rule: null }], truncated: false } } : {}),
    hidden: { features: picked.has(3) ? [3] : [], numbers: [] },
    missing: { features: missing, truncated: false },
    ...(complete ? { price: { currency: 'EUR', lines: [[0, 123450]], total: 123450, recurring: [] } } : {}),
  }
}

export function stack(options: StackOptions = {}): Stack {
  const s: Stack = { fetch: vi.fn(), evaluates: [], orders: [], quoteRequests: [], calls: [] }
  s.fetch.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    s.calls.push({ url, init })
    const path = new URL(url).pathname
    if (path.startsWith('/v1/catalog/current/')) return json({ catalog_id: CATALOG, version: VERSION })
    if (path === `/v1/catalog/${VERSION}`) return json(options.document ?? doc)
    if (path === '/v1/evaluate') {
      const body = JSON.parse(String(init?.body))
      s.evaluates.push(body)
      const forced = options.evaluateResponse?.(body)
      if (forced) return forced
      return json((options.reply ?? defaultReply)(body))
    }
    if (path === '/v1/orders/evaluate') {
      const body = JSON.parse(String(init?.body))
      s.orders.push(body)
      // the scripted engine: one fixture amount per unit, so the page has numbers to draw (the page itself adds nothing)
      const amounts = body.positions.map((p: Body) => 100000 * p.quantity)
      return json({ v: 1, ruleset_version: VERSION, status: 'valid', complete: true, positions: body.positions.map((p: Body) => ({ reply: defaultReply({ selections: p.selections }) })),
        order: { mode: 'order', subtotal: 777000, amounts, lines: [[0, 5000]], total: 782000 } })
    }
    if (path === '/v1/quote-requests') {
      const body = JSON.parse(String(init?.body))
      s.quoteRequests.push({ body, headers: new Headers(init?.headers) })
      return options.quote ? options.quote(body) : json({ id: 'qr-1', status: 'new', created_at: '2026-12-09T10:00:00Z' }, 201)
    }
    const asset = /^\/v1\/assets\/([0-9a-f]{64})$/.exec(path)
    if (asset && options.assets?.[asset[1] as string]) return new Response(options.assets[asset[1] as string] as BodyInit, { status: 200 })
    return json({ error: 'NOT_FOUND', message: 'no' }, 404)
  })
  return s
}

/** Mounts an element wired to a stack and waits for the first reply to be drawn. */
export async function mount(s: Stack, attrs: Record<string, string> = {}, setup?: (el: any) => void): Promise<any> {
  await import('../src/index')
  const el = document.createElement('osnova-configurator') as any
  el.fetch = s.fetch
  el.mediaLoader = () => import('../src/media-entry')
  el.unblockLoader = () => import('../src/unblock-entry')
  el.priceDetailsLoader = () => import('../src/price-details-entry')
  el.quoteLoader = () => import('../src/quote-entry')
  const all = { catalog: CATALOG, key: KEY, api: API, quotes: QUOTES, locale: 'en', ...attrs }
  for (const [k, v] of Object.entries(all)) if (v !== '') el.setAttribute(k, v)
  setup?.(el)
  document.body.append(el)
  await settle()
  return el
}

export const settle = async (ms = 20) => { await new Promise((r) => setTimeout(r, ms)) }
export const $ = (el: HTMLElement, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement | null
export const $$ = (el: HTMLElement, sel: string) => [...el.shadowRoot!.querySelectorAll(sel)] as HTMLElement[]
export const text = (el: HTMLElement) => el.shadowRoot!.textContent ?? ''

export function click(node: HTMLElement) {
  node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
  if (node instanceof HTMLInputElement && (node.type === 'radio' || node.type === 'checkbox')) {
    // a click that was not cancelled checks the input and fires change (jsdom does this for dispatched clicks)
  }
}
export function type(node: HTMLInputElement | HTMLTextAreaElement, value: string) {
  node.value = value
  node.dispatchEvent(new Event('input', { bubbles: true }))
}
