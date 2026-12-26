// The basket (opt-in `basket` attribute): several complete configurations of one catalog, each with its own quantity, priced together by
// `POST /v1/orders/evaluate` through the client SDK's `Basket`. This file is a separate download (`basket.js`), fetched only by a page that
// sets `basket`. It adds nothing up and prices nothing: every position amount, order line and total is the engine's, drawn as given
// (rules 2, 276); the positions live in memory only (rule 280, 95). It takes the client from the host, so it bundles none of it.
import type { AnswerValue, Basket, BasketEvaluation, Catalog, Configuration, Money, OrdersEvaluateRequest, OrdersEvaluateResponse, Session } from '@osnova-cpq/client'
import type { QuoteRequestPayload, QuoteRequestPositionPayload } from '@osnova-cpq/client/quote-request'
import { basketStrings, questionsLeftText, sub, type BasketStrings } from './basket-strings'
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
  /** Null also while the answer to the buyer's last change is awaited, or when it failed: an older one is never added. */
  config(): Configuration | null
  /** `redraw` of dom.ts, which the main file carries. */
  redraw(parent: Element, next: Node[]): void
  /** The element: the basket's event is sent from it (composed, bubbling). */
  readonly el: HTMLElement
  /** Open a saved position in the wizard to change its answers. */
  restore(answers: Record<string, AnswerValue>, finished: string[]): void
  /** Navigate to a question code (for "N questions left"). */
  goToQuestion(code: string): void
  /** Count of blocking issues and the code of the first reachable one. */
  firstBlocking(): { count: number; firstCode: string | null }
  vat(): HTMLElement | null
  money(m: Money): string
  render(): void
  /** Reuse an equivalent single-position `/v1/orders/evaluate` reply from `price-details.js` when present. */
  cachedOrder?(req: OrdersEvaluateRequest): OrdersEvaluateResponse | null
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
  const n = /^\s*\d{1,10}\s*$/.test(text) ? Number(text) : 0
  return n && n <= 1_000_000_000 ? n : null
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
  return { answers, finished: p.finished.flatMap((f) => c.featureByIdx(f)?.code ?? []) }
}

export class BasketUi {
  readonly #host: BasketHost
  #items: Item[] = []
  #eval: BasketEvaluation | null = null
  /** The positions `#eval` is about, in its order; a changed position is another object, so it never shows an old amount. */
  #priced: Item[] = []
  /** The positions of the quote request on its way. */
  #sent: Item[] = []
  /** Quantities being typed, not yet taken. */
  #typed = new Map<Item, string>()
  #pending = false
  #token = 0
  #editing: number | null = null
  #added: Item | null = null
  #addedKey = ''
  #dialog: HTMLDialogElement | null = null
  #dialogTitle: HTMLElement | null = null
  #dialogClose: HTMLButtonElement | null = null
  #dialogBody: HTMLElement | null = null
  #closingForEdit = false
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
      this.#sent = [...this.#items]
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

  #name(i: number, items = this.#items): string {
    return items[i]?.label || sub(this.#t.position, { n: i + 1 })
  }

  /** The prefix that names the position a quote refusal concerns (0-based `position` of the quote Worker). */
  refusal(position: number | undefined): () => string {
    const sent = this.#sent
    return () => (sent[position ?? -1] ? sub(this.#t.refused, { name: this.#name(position as number, sent) }) : '')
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

  /** The request went through: what it carried is spent; a position added or changed since stays. */
  clear(): void {
    const editing = this.#items[this.#editing ?? -1]
    this.#items = this.#items.filter((it) => !this.#sent.includes(it))
    const at = editing ? this.#items.indexOf(editing) : -1
    this.#editing = at < 0 ? null : at
    this.#bad.clear()
    this.#changed()
  }

  dispose(): void {
    this.#token++
    this.#closeDialog()
  }

  /** Called when the buyer changes an answer: clears "Added to basket." once answers diverge. */
  syncCurrent(): void {
    if (!this.#added) return
    const parts = this.#parts()
    if (!parts || JSON.stringify(parts) !== this.#addedKey) {
      this.#added = null
      this.#addedKey = ''
    }
  }

  /** Opens or refreshes the basket drawer dialog (used from any step via price panel). */
  openDrawer(): void {
    const root = this.#host.el.shadowRoot
    if (!root) return
    if (!this.#dialog) {
      const title = h('strong', {}, this.#t.title)
      const closeBtn = h('button', { type: 'button', class: 'btn', part: 'button', onclick: () => this.#dialog?.close() }, this.#t.close) as HTMLButtonElement
      const body = h('div', { class: 'basket-dialog-body' })
      const dialog = h('dialog', { class: 'basket-dialog', 'aria-label': this.#t.title, onclick: (e) => { if (e.target === dialog) dialog.close() } },
        h('div', { class: 'zoom-row' }, title, closeBtn),
        body)
      dialog.addEventListener('close', () => {
        const returnFocus = !this.#closingForEdit
        this.#closingForEdit = false
        dialog.remove()
        this.#dialog = null
        this.#dialogTitle = null
        this.#dialogClose = null
        this.#dialogBody = null
        if (returnFocus) root.querySelector<HTMLElement>('[data-focus="basket-open-drawer"]')?.focus()
      })
      this.#dialog = dialog
      this.#dialogTitle = title
      this.#dialogClose = closeBtn
      this.#dialogBody = body
      root.append(dialog)
      this.#syncDialog()
      if (typeof dialog.showModal === 'function') dialog.showModal()
      else dialog.setAttribute('open', '')
    } else {
      this.#syncDialog()
    }
  }

  #closeDialog(): void {
    if (!this.#dialog) return
    try { this.#dialog.close() } catch { /* not open */ }
    this.#dialog?.remove()
    this.#dialog = null
    this.#dialogTitle = null
    this.#dialogClose = null
    this.#dialogBody = null
  }

  syncView(): void {
    this.#syncDialog()
  }

  #syncDialog(): void {
    if (!this.#dialog || !this.#dialogBody) return
    this.#dialog.setAttribute('aria-label', this.#t.title)
    if (this.#dialogTitle) this.#dialogTitle.textContent = this.#t.title
    if (this.#dialogClose) this.#dialogClose.textContent = this.#t.close
    const panel = this.panel()
    const vat = this.#host.vat()
    if (vat) (panel as Element).querySelector('.total')?.append(vat)
    const body = this.#dialogBody
    const active = this.#host.el.shadowRoot?.activeElement as HTMLButtonElement | null | undefined
    const inside = active && body.contains(active)
    this.#host.redraw(body, [panel])
    // the buyer's place stays by itself, unless its button went away or cannot be pressed any more
    if (inside && (!active.isConnected || active.disabled)) this.#dialogClose?.focus()
  }

  #renderAll(): void {
    this.#host.render()
    this.#syncDialog()
  }

  /** Inline rename without re-evaluating /v1/orders/evaluate (no price change). */
  rename(i: number, label: string): void {
    const it = this.#items[i]
    if (!it) return
    const next = label.slice(0, 80)
    const nextItem: Item = { ...it, label: next }
    this.#items[i] = nextItem
    if (this.#priced[i] === it) this.#priced[i] = nextItem
    if (this.#added === it) this.#added = nextItem
    const draft = this.#typed.get(it)
    if (draft !== undefined) { this.#typed.delete(it); this.#typed.set(nextItem, draft) }
    this.#emit()
  }

  /** Add current complete configuration from any step (quantity 1), or update the position being edited. */
  quickAdd(): void {
    const parts = this.#parts()
    if (!parts) return
    if (this.#editing === null && this.#items.length >= MAX_POSITIONS) {
      this.#bad.add('full')
      this.#renderAll()
      return
    }
    const { answers, finished } = answersOf(this.#host.catalog, parts)
    const old = this.#editing === null ? undefined : this.#items[this.#editing]
    const item: Item = { answers, finished, label: old ? old.label : '', quantity: old ? old.quantity : 1 }
    if (this.#editing !== null) {
      this.#items[this.#editing] = item
      this.#editing = null
      this.#added = null
      this.#addedKey = ''
      this.#changed()
      this.openDrawer()
      return
    }
    this.#items.push(item)
    this.#added = item
    this.#addedKey = JSON.stringify(parts)
    this.#bad.clear()
    this.#changed()
  }

  /** Banner shown above the questions while a saved basket position is being edited. */
  editingBanner(): Node | null {
    if (this.#editing === null) return null
    const t = this.#t
    return h('div', { class: 'banner', role: 'status' },
      sub(t.editingBanner, { n: this.#editing + 1 }),
      ' ',
      h('button', { type: 'button', class: 'link-btn', onclick: () => { this.#editing = null; this.#renderAll() } }, t.cancelEdit))
  }

  /** Main action + basket button rendered in the price panel on every step when `basket` is enabled. */
  summaryActions(): Node {
    const t = this.#t
    const ready = this.#parts() !== null
    const { count, firstCode } = this.#host.firstBlocking()
    const stale = !ready && count === 0
    const mainLabel = !ready && count > 0
      ? questionsLeftText(count, this.#host.lang)
      // an answer on its way only greys the button out: a sentence for a tenth of a second would flicker
      : this.#editing !== null
        ? t.updatePosition
        : t.add
    const addedShown = this.#added !== null && this.#items.includes(this.#added) && this.#parts() !== null && JSON.stringify(this.#parts()) === this.#addedKey
    return h('div', { class: 'basket-summary-actions' },
      h('button', {
        type: 'button',
        class: 'btn primary',
        part: 'button primary',
        'data-focus': 'basket-main-action',
        ...(stale ? { disabled: true } : {}),
        onclick: () => {
          if (ready) this.quickAdd()
          else if (firstCode) this.#host.goToQuestion(firstCode)
        },
      }, mainLabel),
      addedShown
        ? h('p', { role: 'status', class: 'hint basket-added' },
            `${t.addedConfirm} `,
            h('button', { type: 'button', class: 'link-btn', onclick: () => this.openDrawer() }, t.openBasket))
        : null,
      h('button', {
        type: 'button',
        class: 'btn',
        part: 'button',
        'data-focus': 'basket-open-drawer',
        onclick: () => this.openDrawer(),
      }, this.#items.length ? `${t.basketButton} (${this.#items.length})` : t.basketButton))
  }

  /** The engine's numbers again, for a changed currency, region or transport. */
  refresh(): void {
    if (!this.#items.length) return
    this.#eval = null
    this.#priced = []
    this.#pending = true
    this.#emit()
    void this.#evaluate()
  }

  #emit(): void {
    const o = this.#eval?.order
    const total = o?.kind === 'priced' && !this.#pending ? o.total : null
    const detail: OsnovaBasketChangeDetail = {
      size: this.#items.length,
      positions: this.#items.map((it) => ({ label: it.label, quantity: it.quantity })),
      total: total ? { currency: total.currency, minor: total.amountMinor.toString(), formatted: this.#host.money(total) } : null,
    }
    this.#host.el.dispatchEvent(new CustomEvent('osnova-basket-change', { detail, bubbles: true, composed: true }))
  }

  async #evaluate(): Promise<void> {
    const token = ++this.#token
    if (!this.#items.length) {
      this.#eval = null
      this.#pending = false
      return this.#host.render()
    }
    this.#pending = true
    this.#renderAll()
    try {
      const b = this.#newBasket()
      const items = [...this.#items]
      for (const it of items) b.add(it.answers, it.quantity, it.finished)
      const req = b.toRequest()
      const cached = items.length === 1 ? this.#host.cachedOrder?.(req) : null
      const ev = cached?.positions[0]?.reply && 'domains' in cached.positions[0].reply ? b.hydrate(cached, req) : await b.evaluate()
      if (token !== this.#token) return
      this.#eval = ev
      this.#priced = items
    } catch (e) {
      if (token !== this.#token) return
      this.#eval = null
      this.#host.fail(e)
    }
    this.#pending = false
    this.#renderAll()
    this.#emit()
  }

  #changed(): void {
    this.#pending = this.#items.length > 0
    if (!this.#pending) this.#eval = null
    this.#emit()
    void this.#evaluate()
  }

  #commit(): void {
    const parts = this.#parts()
    if (!parts) return this.#host.render()
    const editing = this.#editing
    const quantity = quantityOf(this.#draft.quantity)
    this.#bad.clear()
    if (editing === null && quantity === null) { this.#bad.add('new'); return this.#host.render() }
    if (editing === null && this.#items.length >= MAX_POSITIONS) { this.#bad.add('full'); return this.#host.render() }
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

  #setQuantity(it: Item, text: string): void {
    this.#typed.delete(it)
    const i = this.#items.indexOf(it)
    if (i < 0) return
    const q = quantityOf(text)
    if (q === null) { this.#bad.add(i); return this.#host.render() }
    this.#bad.delete(i)
    if (it.quantity === q) return this.#host.render()
    this.#items[i] = { ...it, quantity: q }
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
    for (const k of this.#bad) if (k !== i) next.add(typeof k === 'number' && k > i ? k - 1 : k)
    this.#bad = next
  }

  #edit(i: number): void {
    const it = this.#items[i]
    if (!it) return
    this.#editing = i
    this.#draft = { label: it.label, quantity: '1' }
    this.#bad.clear()
    this.#closingForEdit = true
    this.#closeDialog()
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
    out.push(h('ul', { class: 'lines basket-list', 'aria-busy': String(this.#pending) }, ...this.#items.map((it, i) => {
      const pricedIdx = this.#priced.indexOf(it)
      const amount = o?.kind === 'priced' ? o.positionAmounts[pricedIdx] : undefined
      const unitPrice = pricedIdx >= 0 ? this.#eval?.positions[pricedIdx]?.price?.total : undefined
      const name = this.#name(i)
      const stepQty = (delta: number) => {
        const cur = this.#items[i]
        if (!cur) return
        const next = Math.min(1_000_000_000, Math.max(1, cur.quantity + delta))
        this.#setQuantity(cur, String(next))
      }
      return h('li', { 'data-position': String(i), class: 'basket-item' },
        h('div', { class: 'basket-item-head' },
          h('strong', {}, name),
          amount ? h('span', { part: 'price', class: 'num' }, `${t.amount}: ${money(amount)}`) : null),
        h('input', {
          type: 'text',
          class: 'basket-name-input',
          'data-focus': `basket-name-${i}`,
          maxlength: 80,
          value: it.label,
          placeholder: t.namePlaceholder,
          'aria-label': `${t.label}: ${name}`,
          oninput: (e) => {
            const val = (e.target as HTMLInputElement).value
            this.rename(i, val)
            const nextName = val.slice(0, 80) || sub(t.position, { n: i + 1 })
            const li = (e.target as HTMLElement).closest('li')
            if (li) {
              const titleEl = li.querySelector<HTMLElement>('.basket-item-head strong')
              if (titleEl) titleEl.textContent = nextName
              li.querySelector<HTMLElement>('.qty-btn:first-child')?.setAttribute('aria-label', sub(t.fewer, { name: nextName }))
              li.querySelector<HTMLElement>(`[data-focus="basket-qty-${i}"]`)?.setAttribute('aria-label', `${m.quantity}: ${nextName}`)
              li.querySelector<HTMLElement>('.qty-btn:last-child')?.setAttribute('aria-label', sub(t.more, { name: nextName }))
              li.querySelector<HTMLElement>(`[data-position-edit="${i}"]`)?.setAttribute('aria-label', `${t.edit}: ${nextName}`)
              li.querySelector<HTMLElement>(`[data-position-remove="${i}"]`)?.setAttribute('aria-label', `${t.remove}: ${nextName}`)
              const rem = li.querySelector<HTMLElement>('.basket-chars-left')
              if (rem) {
                const left = 80 - val.length
                rem.textContent = left <= 10 ? sub(t.charsLeft, { n: left }) : ''
              }
            }
          },
        }),
        h('span', { class: 'hint basket-chars-left', 'aria-live': 'polite' }, it.label.length >= 70 ? sub(t.charsLeft, { n: 80 - it.label.length }) : ''),
        // its line is kept while the price is on its way, so the list does not jump
        h('span', { class: 'hint num' }, unitPrice ? money(unitPrice) : '\u00a0'),
        h('div', { class: 'row basket-item-controls' },
          h('div', { class: 'qty-stepper' },
            h('button', { type: 'button', class: 'btn qty-btn', part: 'button', 'aria-label': sub(t.fewer, { name }), disabled: it.quantity <= 1, onclick: () => stepQty(-1) }, '−'),
            h('input', { type: 'text', 'data-focus': `basket-qty-${i}`, 'aria-label': `${m.quantity}: ${name}`, value: this.#typed.get(it) ?? String(it.quantity), ...(this.#bad.has(i) ? { 'aria-invalid': 'true' } : {}),
              oninput: (e) => { const cur = this.#items[i]; if (cur) this.#typed.set(cur, (e.target as HTMLInputElement).value) },
              onchange: (e) => { const cur = this.#items[i]; if (cur) this.#setQuantity(cur, (e.target as HTMLInputElement).value) },
              // a field drawn again under the cursor sends no `change`; a field taken off the page by a redraw is not left
              onblur: (e) => { setTimeout(() => { const cur = this.#items[i]; const text = cur ? this.#typed.get(cur) : undefined; if (cur && text !== undefined && (e.target as Node).isConnected) this.#setQuantity(cur, text) }) } }),
            h('button', { type: 'button', class: 'btn qty-btn', part: 'button', 'aria-label': sub(t.more, { name }), onclick: () => stepQty(1) }, '+')),
          h('button', { type: 'button', class: 'btn', part: 'button', 'data-position-edit': String(i), 'aria-label': `${t.edit}: ${name}`, onclick: () => this.#edit(i) }, t.edit),
          h('button', { type: 'button', class: 'btn', part: 'button', 'data-position-remove': String(i), 'aria-label': `${t.remove}: ${name}`, onclick: () => this.#remove(i) }, t.remove)),
        this.#bad.has(i) ? h('span', { class: 'error', role: 'alert' }, m.quantityProblem) : null)
    })))
    // known totals are dimmed while the new ones are on their way: a line that comes and goes would move the page
    if (this.#pending) out.push(h('p', { role: 'status', class: o ? 'sr-only' : 'hint' }, m.calculating))
    if (o?.kind === 'priced') {
      out.push(h('dl', { class: 'summary', 'aria-busy': String(this.#pending) },
        h('dt', {}, t.subtotal), h('dd', {}, money(o.subtotal)),
        ...o.lines.flatMap((l) => [h('dt', {}, l.name), h('dd', {}, money(l.amount))])))
      out.push(h('p', { class: 'total', part: 'total', 'aria-busy': String(this.#pending) }, `${t.orderTotal}: ${money(o.total)}`))
    } else if (o?.kind === 'stopped') out.push(h('p', { class: 'hint' }, t.stopped))
    return h('section', { class: 'panel', part: 'basket' }, ...out)
  }
}

export const create = (host: BasketHost): BasketUi => new BasketUi(host)
