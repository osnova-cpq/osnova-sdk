// Lazy quote request form (`quote.js`, rule 279, 281): loaded when the buyer reaches Review or requests a quote.
import type { Configuration, Session } from '@osnova-cpq/client'
import type { BasketUi } from './basket'
import { h } from './dom'
import type { OsnovaErrorDetail, OsnovaQuoteRequestedDetail } from './events'
import { checkBuyer, quoteBody, retryFor, sendQuoteRequest, type Buyer, type Sent } from './quote'
import { fillQ, quoteStrings, type Lang } from './quote-strings'
import type { Strings } from './strings'

type Say = () => string
const freshQuote = (sent: string | null = null) => ({ open: false, touched: false, sending: false, error: null as Say | null, sent, retry: null as Sent | null })

export interface QuoteFormHost {
  readonly catalogId: string
  readonly apiKey: string
  readonly lang: Lang
  readonly t: Strings
  readonly fetchFn: typeof fetch
  errorSentence(code: string): string
  quoteUrl(): string | null
  session(): Session | null
  basket(): BasketUi | null
  stale(): boolean
  evaluateFailed(e: unknown, session: Session): void
  emit<T>(name: string, detail: T): void
  render(): void
}

export class QuoteFormUi {
  readonly #host: QuoteFormHost
  #buyer: Buyer = { name: '', phone: '', email: '', comment: '', quantity: '1' }
  #quote = freshQuote()

  constructor(host: QuoteFormHost) {
    this.#host = host
  }

  get open(): boolean { return this.#quote.open }
  set open(v: boolean) { this.#quote.open = v }

  reset(): void {
    this.#quote = freshQuote()
  }

  form(cfg: Configuration): Node {
    const t = quoteStrings(this.#host.lang)
    const m = this.#host.t
    const bm = this.#host.basket()
    const q = this.#quote
    if (q.sent) {
      return h('div', { class: 'ok', role: 'status' }, h('h3', {}, t.sentTitle), h('p', {}, fillQ(t.sentBody, { id: q.sent })),
        h('button', { type: 'button', class: 'btn', onclick: () => { this.#quote = freshQuote(); this.#host.render() } }, t.newRequest))
    }
    if (bm ? bm.size === 0 : !cfg.complete || !cfg.canFinalize) return bm ? h('div') : h('p', { class: 'hint' }, m.quoteIncomplete)
    if (!q.open) return h('button', { type: 'button', class: 'btn primary', part: 'button primary', 'data-focus': 'quote-open', onclick: () => { this.#quote.open = true; this.#host.render() } }, m.requestQuote)
    const { problems } = checkBuyer(this.#buyer)
    const show = q.touched
    const field = (key: keyof Buyer, label: string, type: string, bad: boolean, msg: string) => h('label', { class: 'field' }, label,
      key === 'comment' ? h('textarea', { 'data-focus': `buyer-${key}`, oninput: (e: Event) => { this.#buyer[key] = (e.target as HTMLTextAreaElement).value } }, this.#buyer[key])
        : h('input', { type, 'data-focus': `buyer-${key}`, value: this.#buyer[key], ...(show && bad ? { 'aria-invalid': 'true' } : {}), oninput: (e) => { this.#buyer[key] = (e.target as HTMLInputElement).value } }),
      show && bad ? h('span', { class: 'error', role: 'alert' }, msg) : null)
    return h('form', { class: 'quote panel', part: 'form', novalidate: true, onsubmit: (e) => { e.preventDefault(); void this.#submit(cfg) } },
      h('h3', {}, t.quoteTitle),
      field('name', t.yourName, 'text', Boolean(problems.name), t.nameProblem),
      field('phone', t.yourPhone, 'tel', false, ''),
      field('email', t.yourEmail, 'email', false, ''),
      h('p', { class: show && problems.contact ? 'error' : 'hint', ...(show && problems.contact ? { role: 'alert' } : {}) }, show && problems.contact ? t.contactProblem : t.contactHint),
      bm ? null : field('quantity', m.quantity, 'text', Boolean(problems.quantity), m.quantityProblem),
      field('comment', t.yourComment, 'text', false, ''),
      q.error ? h('p', { class: 'error', role: 'alert' }, q.error()) : null,
      h('div', { class: 'nav' },
        h('button', { type: 'button', class: 'btn', onclick: () => { this.#quote.open = false; this.#host.render() } }, m.cancel),
        h('button', { type: 'submit', class: 'btn primary', part: 'button primary', disabled: q.sending }, q.sending ? t.sending : t.send)))
  }

  async #submit(cfg: Configuration): Promise<void> {
    const session = this.#host.session()
    const url = this.#host.quoteUrl()
    const quote = this.#quote
    if (!session || !url || quote.sending) return
    this.#quote.touched = true
    const { problems, quantity } = checkBuyer(this.#buyer)
    if (Object.keys(problems).length) { this.#host.render(); return }
    this.#quote.sending = true
    this.#quote.error = null
    this.#host.render()
    const bm = this.#host.basket()
    if (!bm && this.#host.stale()) {
      const now = await session.evaluate().catch((e) => { this.#host.evaluateFailed(e, session) })
      if (quote !== this.#quote) return
      if (!now?.complete || !now.canFinalize) { quote.sending = false; this.#host.render(); return }
      cfg = now
    }
    const body = bm ? bm.body(this.#host.catalogId, this.#buyer) : quoteBody(this.#host.catalogId, session.catalog, session, cfg, this.#buyer, quantity)
    if (!body) { this.#quote.sending = false; this.#host.render(); return }
    quote.retry = retryFor(body, quote.retry)
    const result = await sendQuoteRequest(body, { quoteApiUrl: url, apiKey: this.#host.apiKey, lang: this.#host.lang, fetch: this.#host.fetchFn, idempotencyKey: quote.retry.key, errorSentence: (code) => this.#host.errorSentence(code) })
    this.#quote.sending = false
    if (result.ok) {
      this.#quote = freshQuote(result.id)
      this.#buyer = { name: '', phone: '', email: '', comment: '', quantity: '1' }
      bm?.clear()
      this.#host.emit<OsnovaQuoteRequestedDetail>('osnova-quote-requested', { id: result.id })
    } else {
      const named = bm?.refusal(result.position)
      this.#quote.error = () => (named?.() ?? '') + this.#host.errorSentence(result.code)
      this.#host.emit<OsnovaErrorDetail>('osnova-error', { code: result.code, message: result.message, retryable: result.retryable, status: result.status, ...(result.requestId ? { requestId: result.requestId } : {}), during: 'quote' })
    }
    this.#host.render()
  }
}

export const create = (host: QuoteFormHost): QuoteFormUi => new QuoteFormUi(host)
