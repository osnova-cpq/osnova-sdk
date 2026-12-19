// The basket (opt-in `basket` attribute): several complete configurations of one catalog, each with its own quantity, priced together by
// `POST /v1/orders/evaluate` through the client SDK's `Basket`. This file is a separate download (`basket.js`), fetched only by a page that
// sets `basket`. It adds nothing up and prices nothing: every position amount, order line and total is the engine's, drawn as given
// (rules 2, 276); the positions live in memory only (rule 280, 95). It takes the client from the host, so it bundles none of it.
import type { AnswerValue, Basket, BasketEvaluation, Catalog, Configuration, Money, Session } from '@osnova-cpq/client'
import type { QuoteRequestPayload, QuoteRequestPositionPayload } from '@osnova-cpq/client/quote-request'
import { basketStrings, sub, type BasketStrings } from './basket-strings'
import { deviceToday } from '@osnova-cpq/client/dates'
import { h } from './dom'
import type { OsnovaBasketChangeDetail } from './events'
import { positionsBody, settledParts, type SettledParts } from './settled'
import type { Strings } from './strings'

const MAX_POSITIONS = 50

export interface BasketHost {
  readonly catalog: Catalog
  readonly lang: 'en' | 'uk'
  /** The element's own sentences (quantity problem, "Calculating…", "Total"). */
  readonly t: Strings
  session(): Session | null
  config(): Configuration | null
  /** The element: the basket's event is sent from it (composed, bubbling). */
  readonly el: HTMLElement
  /** Open a saved position in the wizard to change its answers. */
  restore(answers: Record<string, AnswerValue>, finished: string[]): void
  money(m: Money): string
  render(): void
  fail(e: unknown): void
}

interface Item {
  answers: Record<string, AnswerValue>
  finished: string[]
  label: string
  quantity: number
}

/** Format hygiene only: a whole quantity in the engine's published range. */
function quantityOf(text: string): number | null {
  const q = text.trim()
  return /^\d{1,10}$/.test(q) && Number(q) >= 1 && Number(q) <= 1_000_000_000 ? Number(q) : null
}

/** Answers by code from settled indexes: the form the client's Basket takes. */
function answersOf(c: Catalog, p: SettledParts): { answers: Record<string, AnswerValue>; finished: string[] } {
  const answers: Record<string, AnswerValue> = {}
  for (const [f, o] of p.selections) {
    const feature = c.featureByIdx(f)
    const option = c.optionByIdx(o)
    if (!feature || !option) continue
    if (feature.kind === 'multi_choice') ((answers[feature.code] ??= []) as string[]).push(option.code)
    else answers[feature.code] = option.code
  }
  for (const [n, v] of p.numbers) {
    const q = c.numberByIdx(n)
    if (q) answers[q.code] = v
  }
  for (const [x, v] of p.texts) {
    const q = c.textByIdx(x)
    if (q) answers[q.code] = v
  }
  return { answers, finished: p.finished.map((f) => c.featureByIdx(f)?.code).filter((code): code is string => code !== undefined) }
}

export class BasketUi {
  readonly #host: BasketHost
  #items: Item[] = []
  #eval: BasketEvaluation | null = null
  #pending = false
  #token = 0
  #editing: number | null = null
  #draft = { label: '', quantity: '1' }
  #bad = new Set<number | 'new' | 'full'>()

  constructor(host: BasketHost) {
    this.#host = host
  }

  /** A client `Basket` for the element's current region, currency and day. */
  #newBasket(): Basket {
    const o = this.#host.session()?.options
    const catalog = this.#host.catalog
    const dated = (catalog.document.numbers ?? []).some((n) => n.display === 'date')
    return catalog.basket({ region: o?.region ?? '', currency: o?.currency ?? '', ...(dated ? { today: deviceToday() } : {}) })
  }

  /** The settled choices of the configuration on screen, or null while it is not complete and finalizable. */
  #parts(): SettledParts | null {
    const cfg = this.#host.config()
    const s = this.#host.session()
    return cfg && s && cfg.status === 'valid' && cfg.complete && cfg.canFinalize ? settledParts(this.#host.catalog, s.toRequest(), cfg) : null
  }

  /** The whole quote request (one position per basket item) for the buyer; null, with the failure shown, when it cannot be built. */
  body(catalogId: string, buyer: { name: string; phone: string; email: string; comment: string }): QuoteRequestPayload | null {
    try {
      const s = this.#host.session()
      const req = s?.toRequest()
      return positionsBody(catalogId, this.#host.catalog, { region: s?.options.region ?? '', currency: s?.options.currency ?? '', ...(req?.today !== undefined ? { today: req.today as number } : {}) }, this.positions(), buyer)
    } catch (e) {
      this.#host.fail(e)
      return null
    }
  }

  get size(): number {
    return this.#items.length
  }

  get #t(): BasketStrings {
    return basketStrings(this.#host.lang)
  }

  #name(i: number): string {
    return this.#items[i]?.label || sub(this.#t.position, { n: i + 1 })
  }

  /** The prefix that names the position a quote refusal concerns (0-based `position` of the quote Worker). */
  refusal(position: number | undefined): string {
    return position === undefined || !this.#items[position] ? '' : sub(this.#t.refused, { name: this.#name(position) })
  }

  /** The positions as the quote request takes them, each with the settled choices it was added with. */
  positions(): QuoteRequestPositionPayload[] {
    const b = this.#newBasket()
    for (const it of this.#items) b.add(it.answers, it.quantity, it.finished)
    return b.toQuotePositions().map((p, i) => {
      const label = this.#items[i]?.label
      return { ...(p as unknown as QuoteRequestPositionPayload), ...(label ? { label } : {}) }
    })
  }

  /** The request went through: the basket is spent. */
  clear(): void {
    this.dispose()
    this.#items = []
    this.#eval = null
    this.#pending = false
    this.#editing = null
    this.#bad.clear()
    this.#emit()
  }

  dispose(): void {
    this.#token++
  }

  /** The engine's numbers again, for a changed currency or region. */
  refresh(): void {
    if (this.#items.length) void this.#evaluate()
  }

  #detail(): OsnovaBasketChangeDetail {
    const o = this.#eval?.order
    const total = o?.kind === 'priced' ? o.total : null
    return {
      size: this.#items.length,
      positions: this.#items.map((it) => ({ label: it.label, quantity: it.quantity })),
      total: total ? { currency: total.currency, minor: total.amountMinor.toString(), formatted: this.#host.money(total) } : null,
    }
  }

  #emit(): void {
    this.#host.el.dispatchEvent(new CustomEvent<OsnovaBasketChangeDetail>('osnova-basket-change', { detail: this.#detail(), bubbles: true, composed: true }))
  }

  async #evaluate(): Promise<void> {
    const token = ++this.#token
    if (!this.#items.length) {
      this.#eval = null
      this.#pending = false
      this.#host.render()
      return
    }
    this.#pending = true
    this.#host.render()
    try {
      const b = this.#newBasket()
      for (const it of this.#items) b.add(it.answers, it.quantity, it.finished)
      const ev = await b.evaluate()
      if (token !== this.#token) return
      this.#eval = ev
    } catch (e) {
      if (token !== this.#token) return
      this.#eval = null
      this.#host.fail(e)
    }
    this.#pending = false
    this.#host.render()
    this.#emit()
  }

  #changed(): void {
    this.#emit()
    void this.#evaluate()
  }

  #commit(): void {
    const parts = this.#parts()
    if (!parts) return
    const editing = this.#editing
    const quantity = quantityOf(this.#draft.quantity)
    this.#bad.clear()
    if (editing === null && quantity === null) { this.#bad.add('new'); this.#host.render(); return }
    if (editing === null && this.#items.length >= MAX_POSITIONS) { this.#bad.add('full'); this.#host.render(); return }
    const { answers, finished } = answersOf(this.#host.catalog, parts)
    const label = this.#draft.label.trim()
    const old = editing === null ? undefined : this.#items[editing]
    // an edit keeps the position's quantity and its place
    const item: Item = { answers, finished, label, quantity: old ? old.quantity : (quantity as number) }
    if (editing !== null) this.#items[editing] = item
    else this.#items.push(item)
    this.#editing = null
    this.#draft = { label: '', quantity: '1' }
    this.#changed()
  }

  #setQuantity(i: number, text: string): void {
    const q = quantityOf(text)
    if (q === null) { this.#bad.add(i); this.#host.render(); return }
    this.#bad.delete(i)
    const it = this.#items[i]
    if (!it || it.quantity === q) { this.#host.render(); return }
    it.quantity = q
    this.#changed()
  }

  #remove(i: number): void {
    this.#items.splice(i, 1)
    this.#shiftBad(i)
    if (this.#editing === i) this.#editing = null
    else if (this.#editing !== null && this.#editing > i) this.#editing--
    this.#changed()
  }

  #shiftBad(i: number): void {
    const next = new Set<number | 'new' | 'full'>()
    for (const k of this.#bad) if (typeof k !== 'number') next.add(k)
    for (const k of this.#bad) if (typeof k === 'number' && k !== i) next.add(k > i ? k - 1 : k)
    this.#bad = next
  }

  #edit(i: number): void {
    const it = this.#items[i]
    if (!it) return
    this.#editing = i
    this.#draft = { label: it.label, quantity: '1' }
    this.#bad.clear()
    this.#host.restore(it.answers, it.finished)
  }

  /** The basket section of the review step: add or save, the positions, and the engine's totals. */
  panel(): Node {
    const t = this.#t
    const m = this.#host.t
    const money = (x: Money) => this.#host.money(x)
    const editing = this.#editing
    const ready = this.#parts() !== null
    const out: Node[] = [h('h3', {}, t.title)]
    if (editing !== null) out.push(h('p', { class: 'hint', role: 'status' }, sub(t.editing, { name: this.#name(editing) })))
    if (ready) {
      const field = (key: 'label' | 'quantity', text: string, bad: boolean) => h('label', { class: 'field' }, text,
        h('input', { type: 'text', 'data-focus': `basket-${key}`, value: this.#draft[key], ...(key === 'label' ? { maxlength: 80 } : {}), ...(bad ? { 'aria-invalid': 'true' } : {}), oninput: (e) => { this.#draft[key] = (e.target as HTMLInputElement).value } }),
        bad ? h('span', { class: 'error', role: 'alert' }, m.quantityProblem) : null)
      out.push(h('div', { class: 'row', part: 'form' },
        field('label', t.label, false),
        editing === null ? field('quantity', m.quantity, this.#bad.has('new')) : null,
        h('button', { type: 'button', class: 'btn primary', part: 'button primary', 'data-focus': 'basket-add', onclick: () => this.#commit() }, editing === null ? t.add : t.save),
        editing === null ? null : h('button', { type: 'button', class: 'btn', part: 'button', onclick: () => { this.#editing = null; this.#host.render() } }, t.cancelEdit)))
      if (this.#bad.has('full')) out.push(h('p', { class: 'error', role: 'alert' }, t.full))
    } else {
      out.push(h('p', { class: 'hint' }, t.incomplete))
    }
    const o = this.#eval?.order
    if (!this.#items.length) {
      out.push(h('p', { class: 'hint' }, t.empty))
      return h('section', { class: 'panel', part: 'basket' }, ...out)
    }
    out.push(h('ul', { class: 'lines' }, ...this.#items.map((it, i) => {
      const amount = o?.kind === 'priced' ? o.positionAmounts[i] : undefined
      const name = this.#name(i)
      return h('li', { 'data-position': String(i) },
        h('strong', {}, name),
        h('label', { class: 'field' }, m.quantity,
          h('input', { type: 'text', 'data-focus': `basket-qty-${i}`, value: String(it.quantity), ...(this.#bad.has(i) ? { 'aria-invalid': 'true' } : {}), onchange: (e) => this.#setQuantity(i, (e.target as HTMLInputElement).value) })),
        amount ? h('span', { part: 'price' }, `${t.amount}: ${money(amount)}`) : null,
        h('button', { type: 'button', class: 'btn', part: 'button', 'data-position-edit': String(i), 'aria-label': `${t.edit}: ${name}`, onclick: () => this.#edit(i) }, t.edit),
        h('button', { type: 'button', class: 'btn', part: 'button', 'data-position-remove': String(i), 'aria-label': `${t.remove}: ${name}`, onclick: () => this.#remove(i) }, t.remove),
        this.#bad.has(i) ? h('span', { class: 'error', role: 'alert' }, m.quantityProblem) : null)
    })))
    if (this.#pending) out.push(h('p', { role: 'status' }, m.calculating))
    if (o?.kind === 'priced') {
      out.push(h('dl', { class: 'summary' },
        h('dt', {}, t.subtotal), h('dd', {}, money(o.subtotal)),
        ...o.lines.flatMap((l) => [h('dt', {}, l.name), h('dd', {}, money(l.amount))])))
      out.push(h('p', { class: 'total', part: 'total' }, `${t.orderTotal}: ${money(o.total)}`))
    } else if (o?.kind === 'stopped') out.push(h('p', { class: 'hint' }, t.stopped))
    return h('section', { class: 'panel', part: 'basket' }, ...out)
  }
}

export const create = (host: BasketHost): BasketUi => new BasketUi(host)
