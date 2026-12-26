// Feature 041: the basket. Positions are added by answers by code; the evaluation is one request to `/v1/orders/evaluate`; every figure is the engine's,
// wrapped as `Money`, never added up or multiplied by the SDK.
import { describe, expect, it, vi } from 'vitest'
import sampleDoc from '../../../api-types/examples/catalog-document.json' with { type: 'json' }
import { Catalog } from '../../src/catalog'
import { ContractError, InvalidAnswerError } from '../../src/errors'
import { Transport } from '../../src/transport'

const doc = { ...(sampleDoc as any), quantity_mode: 'per_item', order_prices: [{ idx: 0, code: 'install', name: 'Installation' }, { idx: 1, code: 'delivery', name: 'Delivery' }] }
const VERSION = '9f2c4e1ab07d3c58e61f0a2b4d7c9e13'

function reply(total: number): any {
  return {
    v: 1, ruleset_version: VERSION, status: 'valid', complete: true, can_finalize: true, defaults_applied: [],
    notices: { entries: [], truncated: false }, nested: [], domains: [], bom: [],
    price: { currency: 'EUR', quantity: 1, lines: [[0, total]], total, recurring: [] },
  }
}

const evaluated = (extra: Record<string, unknown> = {}) => ({
  v: 1, ruleset_version: VERSION, status: 'valid', complete: true,
  positions: [{ index: 0, reply: reply(100_000) }, { index: 1, reply: reply(150_000) }],
  order: { mode: 'per_item', subtotal: 450_000, amounts: [300_000, 150_000], lines: [[0, 194_400], [1, 1_500]], total: 645_900 },
  ...extra,
})

function setup(post: unknown) {
  const transport = { post } as unknown as Transport
  const catalog = new Catalog(doc, VERSION, 'http://127.0.0.1:8789', undefined, transport)
  return { catalog, basket: catalog.basket({ region: 'EU', currency: 'EUR' }) }
}

describe('adding, changing and removing positions', () => {
  it('keeps positions in order, with their quantities, and hands out copies', () => {
    const { basket } = setup(vi.fn())
    expect(basket.add({ size: 'small' }, 3)).toBe(0)
    expect(basket.add({ size: 'large', material: 'steel' })).toBe(1)
    expect(basket.size).toBe(2)
    basket.setQuantity(1, 7)
    const copy = basket.positions
    copy[0]!.quantity = 99
    expect(basket.positions.map((p) => p.quantity)).toEqual([3, 7])
    basket.remove(0)
    expect(basket.positions[0]!.answers).toEqual({ size: 'large', material: 'steel' })
    basket.clear()
    expect(basket.size).toBe(0)
  })

  it('refuses what the session refuses, a bad quantity and the 51st position', () => {
    const { basket } = setup(vi.fn())
    expect(() => basket.add({ nope: 'x' })).toThrow(InvalidAnswerError)
    expect(() => basket.add({ size: 'enormous' })).toThrow(InvalidAnswerError)
    for (const q of [0, -1, 1.5, 1_000_000_001]) expect(() => basket.add({ size: 'small' }, q)).toThrow(InvalidAnswerError)
    expect(() => basket.add({ size: 'small' }, 1, ['nope'])).toThrow(InvalidAnswerError)
    expect(() => basket.setQuantity(5, 1)).toThrow(InvalidAnswerError)
    expect(() => basket.remove(5)).toThrow(InvalidAnswerError)
    for (let i = 0; i < 50; i++) basket.add({ size: 'small' })
    expect(() => basket.add({ size: 'small' })).toThrow(InvalidAnswerError)
    expect(basket.size).toBe(50)
  })
})

describe('the request', () => {
  it('has the positions by index, with quantity, and the same forms for the quote API', () => {
    const { basket } = setup(vi.fn())
    basket.add({ size: 'small' }, 3)
    basket.add({ size: 'large', material: 'steel' }, 1, ['extras'])
    const req = basket.toRequest()
    expect(req).toMatchObject({ v: 1, ruleset_version: VERSION, context: { region: 'EU', currency: 'EUR' }, want: ['domains', 'price'] })
    expect(req.positions).toEqual([
      { selections: [[0, 0]], quantity: 3 },
      { selections: [[0, 1], [1, 2]], quantity: 1, finished: [2] },
    ])
    expect(basket.toQuotePositions()).toEqual(req.positions)
  })

  it('carries the day when given', () => {
    const { catalog } = setup(vi.fn())
    const b = catalog.basket({ region: 'EU', currency: 'EUR', today: 20_400 })
    b.add({ size: 'small' })
    expect(b.toRequest().today).toBe(20_400)
  })
})

describe('evaluating', () => {
  it('posts one request and returns the engine\'s figures as money', async () => {
    const post = vi.fn().mockResolvedValue(evaluated())
    const { basket } = setup(post)
    basket.add({ size: 'small' }, 3)
    basket.add({ size: 'large' })
    const out = await basket.evaluate()
    expect(post).toHaveBeenCalledTimes(1)
    expect(post.mock.calls[0]![0]).toBe('/v1/orders/evaluate')
    expect(post.mock.calls[0]![2]).toMatchObject({ maxBytes: 262_144 })
    expect(out.status).toBe('valid')
    expect(out.complete).toBe(true)
    expect(out.positions).toHaveLength(2)
    expect(out.positions[1]!.price?.total.formatted).toBe('1,500.00')
    const order = out.order!
    expect(order.kind).toBe('priced')
    if (order.kind === 'priced') {
      expect(order.mode).toBe('per_item')
      expect(order.subtotal.formatted).toBe('4,500.00')
      expect(order.positionAmounts.map((m) => m.formatted)).toEqual(['3,000.00', '1,500.00'])
      expect(order.lines.map((l) => [l.name, l.amount.formatted])).toEqual([['Installation', '1,944.00'], ['Delivery', '15.00']])
      expect(order.total.amountMinor).toBe(645_900n)
    }
  })

  it('says what stopped the order section, and names a line the document does not name', async () => {
    const { basket } = setup(vi.fn().mockResolvedValue(evaluated({ order: { error: 'ORDER_POSITION_NO_VALUE', position: 1 } })))
    basket.add({ size: 'small' })
    basket.add({ size: 'large' })
    expect((await basket.evaluate()).order).toEqual({ kind: 'stopped', code: 'ORDER_POSITION_NO_VALUE', position: 1 })
    const odd = setup(vi.fn().mockResolvedValue(evaluated({ order: { mode: 'a_future_mode', subtotal: 1, lines: [[9, 5]], total: 6 } })))
    odd.basket.add({ size: 'small' })
    odd.basket.add({ size: 'large' })
    const o = (await odd.basket.evaluate()).order!
    expect(o.kind === 'priced' && o.mode).toBe('a_future_mode')
    expect(o.kind === 'priced' && o.lines[0]!.name).toBe('Order line 9')
  })

  it('leaves an unnamed line empty when the integration names it itself (fallbackNames: false, feature 050)', async () => {
    const post = vi.fn().mockResolvedValue(evaluated({ order: { mode: 'per_item', subtotal: 1, lines: [[9, 5]], total: 6 } }))
    const catalog = new Catalog(doc, VERSION, 'http://127.0.0.1:8789', undefined, { post } as unknown as Transport)
    const basket = catalog.basket({ region: 'EU', currency: 'EUR', fallbackNames: false })
    basket.add({ size: 'small' })
    basket.add({ size: 'large' })
    const o = (await basket.evaluate()).order!
    expect(o.kind === 'priced' && o.lines[0]!.name).toBe('')
  })

  it('has no order section until every position is complete', async () => {
    const incomplete = evaluated({ complete: false })
    delete (incomplete as any).order
    const { basket } = setup(vi.fn().mockResolvedValue(incomplete))
    basket.add({ size: 'small' })
    basket.add({ size: 'large' })
    const out = await basket.evaluate()
    expect(out.complete).toBe(false)
    expect(out.order).toBeUndefined()
  })

  it('refuses an empty basket and a reply that does not fit', async () => {
    const empty = setup(vi.fn())
    await expect(empty.basket.evaluate()).rejects.toThrow(InvalidAnswerError)
    const { basket } = setup(vi.fn().mockResolvedValue({ ...evaluated(), positions: [] }))
    basket.add({ size: 'small' })
    await expect(basket.evaluate()).rejects.toThrow(ContractError)
    const broken = setup(vi.fn().mockResolvedValue(evaluated({ order: { mode: 'order' } })))
    broken.basket.add({ size: 'small' })
    broken.basket.add({ size: 'large' })
    await expect(broken.basket.evaluate()).rejects.toThrow(ContractError)
  })

  it('hydrates a matching raw reply without calling transport.post', () => {
    const post = vi.fn()
    const { basket } = setup(post)
    basket.add({ size: 'small' }, 3)
    basket.add({ size: 'large' })
    const out = basket.hydrate(evaluated() as any)
    expect(post).not.toHaveBeenCalled()
    expect(out.status).toBe('valid')
    expect(out.order?.kind).toBe('priced')
    if (out.order?.kind === 'priced') expect(out.order.total.formatted).toBe('6,459.00')
  })
})

describe('the transport', () => {
  it('sends the key to the order route and takes a body above 16 KiB only when told', async () => {
    const seen: Request[] = []
    const fetchFn = (async (url: string, init: RequestInit) => {
      seen.push(new Request(url, init))
      return new Response('{}', { status: 200 })
    }) as unknown as typeof fetch
    const t = new Transport({ baseUrl: 'https://edge.test', apiKey: 'osn_pk_live_x', fetch: fetchFn })
    const big = { pad: 'x'.repeat(20_000) }
    await expect(t.post('/v1/orders/evaluate', big)).rejects.toThrow()
    await t.post('/v1/orders/evaluate', big, { maxBytes: 262_144 })
    expect(seen[0]!.headers.get('authorization')).toBe('Bearer osn_pk_live_x')
  })
})
