// Lazy price details bundle (`price-details.js`, rule 281): order charges (rule 176) and price breakdown & trace (rule 114).
// Zero arithmetic in TypeScript: every line amount, detail and total comes verbatim from engine replies (rules 2, 56, 276).
import type { Catalog, Configuration, HydratedPriceDetail, HydratedTraceEntry, Money, OrdersEvaluateRequest, OrdersEvaluateResponse, Session } from '@osnova-cpq/client'
import { deviceToday, hmFromMinutes } from '@osnova-cpq/client/dates'
import { formatDate, formatMoney, formatNumber, formatPercent } from '@osnova-cpq/client/format'
import { h, type Child } from './dom'
import { billedBlocksText, daysAheadText, fillPd, priceDetailsStrings, traceSumText, type Lang } from './price-details-strings'
import { settledParts } from './settled'

const DEBOUNCE_MS = 250

export interface PriceDetailsHost {
  readonly catalog: Catalog
  readonly lang: Lang
  session(): Session | null
  config(): Configuration | null
  stale(): boolean
  money(m: Money): string
  vat(): HTMLElement | null
  render(): void
}

type OrderSection =
  | { mode?: string; subtotal: number; amounts?: number[]; lines: [number, number][]; total: number; error?: undefined }
  | { error: string; position?: number }

function detailText(
  d: Pick<HydratedPriceDetail, 'kind' | 'band' | 'included' | 'extra' | 'blocks' | 'quantityNumberCode' | 'quantity' | 'way' | 'formula' | 'value'>,
  catalog: Catalog,
  lang: Lang,
): string {
  const t = priceDetailsStrings(lang)
  const doc = catalog.document
  let base = ''
  if (d.kind === 'slab' && d.band !== undefined) base = fillPd(t.slab, { band: d.band + 1 })
  else if (d.kind === 'range' && d.band !== undefined) base = fillPd(t.range, { band: d.band + 1 })
  else if (d.kind === 'rate' && d.formula !== undefined && d.value !== undefined) {
    const f = doc.formulas?.find((x) => x.idx === d.formula)
    if (!f) return ''
    return `${f.name}: ${formatNumber({ scaled: d.value, scale: f.scale }, lang)}${f.unit ? ` ${f.unit}` : ''}.`
  } else if (d.kind === 'block' && d.included !== undefined && d.blocks !== undefined && d.extra !== undefined) {
    base = d.blocks === 0
      ? fillPd(t.withinIncluded, { included: d.included })
      : fillPd(t.includedExtra, { included: d.included, extra: d.extra, blocks: billedBlocksText(d.blocks, lang) })
  }
  if (d.quantityNumberCode === undefined || d.quantity === undefined) return base
  const n = doc.numbers?.find((x) => x.code === d.quantityNumberCode)
  let what: string
  if (d.way === 'lead') what = `${daysAheadText(d.quantity, lang)}${n ? ` (${n.name.toLowerCase()})` : ''}`
  else if (n?.display === 'date') what = formatDate(d.quantity, lang, 'long')
  else if (n?.display === 'time') what = hmFromMinutes(d.quantity) ?? String(d.quantity)
  else what = `${formatNumber(d.quantity, lang)}${n ? ` ${n.unit ?? n.name.toLowerCase()}` : ''}`
  return fillPd(t.basedOn, { base, what })
}

function traceCauseText(entry: HydratedTraceEntry, region: string, lang: Lang): string {
  const t = priceDetailsStrings(lang)
  const base =
    entry.cause.kind === 'always'
      ? t.traceCauseAlways
      : `${entry.cause.featureName}: ${entry.cause.optionName}`
  return entry.cause.region ? `${base} · ${fillPd(t.traceCauseRegion, { region })}` : base
}

function traceDerivation(entry: HydratedTraceEntry, catalog: Catalog, decimals: number, lang: Lang): string | null {
  const t = priceDetailsStrings(lang)
  const amt = (minor: bigint | number) => formatNumber({ scaled: minor, scale: decimals }, lang)
  if (entry.kind === 'percent') {
    return fillPd(t.tracePercent, { pct: formatPercent({ bps: entry.bps }, lang), base: amt(entry.base.amountMinor), amount: amt(entry.amount.amountMinor) })
  }
  if (entry.kind === 'sum') return traceSumText(entry.of.length, amt(entry.amount.amountMinor), lang)
  if (entry.kind === 'tier' && (entry.mode === 'slab' || entry.mode === 'range')) {
    const mode: 'slab' | 'range' = entry.mode === 'slab' ? 'slab' : 'range'
    return detailText(
      { kind: mode, band: entry.band, quantityNumberCode: entry.quantityNumberCode, quantity: entry.quantity, way: entry.way },
      catalog,
      lang,
    )
  }
  if (entry.kind === 'block') {
    return detailText(
      { kind: 'block', included: entry.included, extra: entry.extra, blocks: entry.blocks, quantityNumberCode: entry.quantityNumberCode, quantity: entry.quantity, way: entry.way },
      catalog,
      lang,
    )
  }
  return null
}

export class PriceDetailsUi {
  readonly #host: PriceDetailsHost
  #timer: ReturnType<typeof setTimeout> | null = null
  #ctl: AbortController | null = null
  #scheduledKey = ''
  #settled: { scope: string; key: string; section: OrderSection | null; raw: OrdersEvaluateResponse | null } | null = null
  #disposed = false

  constructor(host: PriceDetailsHost) {
    this.#host = host
  }

  #info(): { scope: string; key: string; body: string; region: string; currency: string; today: number | undefined } | null {
    const catalog = this.#host.catalog
    const doc = catalog.document
    const cfg = this.#host.config()
    const s = this.#host.session()
    if (!s) return null
    const region = s.options.region
    const currency = s.options.currency
    const scope = JSON.stringify([catalog.version, region, currency])
    const orderPrices = doc.order_prices ?? []
    const eligible =
      orderPrices.length > 0 &&
      cfg !== null &&
      cfg.status === 'valid' &&
      cfg.complete &&
      cfg.canFinalize &&
      !cfg.price?.recommended &&
      !this.#host.stale()
    if (!eligible) return { scope, key: '', body: '', region, currency, today: undefined }
    const req = s.toRequest()
    const parts = settledParts(catalog, req, cfg)
    const position: Record<string, unknown> = {
      selections: parts.selections,
      quantity: 1,
      ...(parts.finished.length ? { finished: parts.finished } : {}),
      ...(parts.numbers.length ? { numbers: parts.numbers } : {}),
      ...(parts.texts.length ? { texts: parts.texts } : {}),
    }
    const today = (doc.numbers ?? []).some((n) => n.display === 'date') ? (typeof req.today === 'number' ? req.today : deviceToday()) : undefined
    const body = JSON.stringify(position)
    const key = JSON.stringify([scope, today ?? null, body])
    return { scope, key, body, region, currency, today }
  }

  /** Called after configuration/session changes; sends at most one debounced /v1/orders/evaluate for the current complete config. */
  sync(): void {
    if (this.#disposed) return
    const info = this.#info()
    if (!info || info.key === '') {
      this.#cancel()
      this.#scheduledKey = ''
      if (!info || (this.#settled && (this.#settled.scope !== info.scope || !this.#host.stale()))) {
        this.#settled = null
      }
      return
    }
    if (this.#settled && this.#settled.key === info.key) {
      this.#cancel()
      this.#scheduledKey = ''
      return
    }
    if (this.#scheduledKey === info.key) return
    this.#cancel()
    this.#scheduledKey = info.key
    const { scope, key, body, region, currency, today } = info
    const catalog = this.#host.catalog
    const ctl = new AbortController()
    this.#ctl = ctl
    this.#timer = setTimeout(() => {
      this.#timer = null
      if (this.#disposed || ctl.signal.aborted || !catalog.transport) return
      const payload = {
        v: 1,
        ruleset_version: catalog.version,
        context: { region, currency },
        ...(today === undefined ? {} : { today }),
        positions: [JSON.parse(body)],
        want: ['domains', 'price'],
      }
      void catalog.transport
        .post<OrdersEvaluateResponse>('/v1/orders/evaluate', payload, { signal: ctl.signal })
        .then((reply) => ({ section: (reply.order ?? null) as OrderSection | null, raw: reply }))
        .catch(() => ({ section: null as OrderSection | null, raw: null as OrdersEvaluateResponse | null }))
        .then(({ section, raw }) => {
          if (this.#disposed || ctl.signal.aborted) return
          if (this.#scheduledKey === key) this.#scheduledKey = ''
          this.#settled = { scope, key, section, raw }
          this.#host.render()
        })
    }, DEBOUNCE_MS)
  }

  /** Returns the raw `/v1/orders/evaluate` reply when strictly equivalent to a single-item basket request. */
  cachedOrder(req: OrdersEvaluateRequest): OrdersEvaluateResponse | null {
    const raw = this.#settled?.raw
    if (!raw || req.positions.length !== 1 || req.positions[0]?.quantity !== 1) return null
    const scope = JSON.stringify([req.ruleset_version, req.context.region, req.context.currency])
    const key = JSON.stringify([scope, req.today ?? null, JSON.stringify(req.positions[0])])
    return key === this.#settled!.key ? raw : null
  }

  #cancel(): void {
    if (this.#timer !== null) {
      clearTimeout(this.#timer)
      this.#timer = null
    }
    if (this.#ctl) {
      this.#ctl.abort()
      this.#ctl = null
    }
  }

  /** True when the settled order reply has at least one positive charge line (for phone bar "excl. services" / «без послуг»). */
  get hasPositiveCharges(): boolean {
    const info = this.#info()
    if (!info || !this.#settled || this.#settled.scope !== info.scope) return false
    if (info.key === '' && !this.#host.stale()) return false
    const sec = this.#settled.section
    if (!sec || sec.error !== undefined) return false
    return sec.lines.some(([, amount]) => amount > 0)
  }

  /** The order charges note rendered under the price (rule 176), or null when none should be shown. */
  chargesNode(): Node | null {
    const doc = this.#host.catalog.document
    const orderPrices = doc.order_prices ?? []
    if (!orderPrices.length) return null
    const cfg = this.#host.config()
    if (cfg?.price?.recommended) return null
    const info = this.#info()
    if (!info || !this.#settled || this.#settled.scope !== info.scope) return null
    if (info.key === '' && !this.#host.stale()) return null
    const updating = this.#settled.key !== info.key
    const sec = this.#settled.section
    const t = priceDetailsStrings(this.#host.lang)
    const nameOf = (idx: number) => orderPrices.find((o) => o.idx === idx)?.name ?? `${t.orderLine} ${idx + 1}`
    if (!sec || sec.error !== undefined) {
      if (updating) return null
      return h('p', { class: 'hint order-charges-unknown', 'data-testid': 'order-charges' }, `${t.quoteMayInclude}: ${orderPrices.map((o) => o.name).join(', ')}.`)
    }
    const lines = sec.lines.filter(([, amount]) => amount !== 0)
    if (!lines.length) return null
    const currency = info.currency
    const decimals = doc.currencies.find((c) => c.code === currency)?.decimals ?? 2
    const lang = this.#host.lang
    return h(
      'dl',
      { class: 'order-charges', 'data-testid': 'order-charges', ...(updating ? { 'aria-busy': 'true' } : {}) },
      ...lines.map(([idx, amount]) =>
        h('div', { class: 'oc-row' }, h('dt', {}, nameOf(idx)), h('dd', {}, formatNumber({ scaled: amount, scale: decimals }, lang))),
      ),
      h(
        'div',
        { class: 'oc-row oc-total' },
        h('dt', {}, t.quoteTotal),
        h('dd', {}, h('span', { 'data-testid': 'quote-total' }, formatMoney(sec.total, currency, lang, { decimals })), this.#host.vat()),
      ),
    )
  }

  /** The contents of the "Price breakdown" disclosure (A2): lines + detail, formula values, and "How is this price made?" trace. */
  breakdownNode(traceOpen: boolean, onToggleTrace: () => void): Node | null {
    const cfg = this.#host.config()
    const price = cfg?.price
    if (!cfg || !price) return null
    const catalog = this.#host.catalog
    const lang = this.#host.lang
    const t = priceDetailsStrings(lang)
    const decimals = catalog.document.currencies.find((c) => c.code === price.currency)?.decimals ?? 2
    const amt = (minor: bigint | number) => formatNumber({ scaled: minor, scale: decimals }, lang)
    const region = this.#host.session()?.options.region ?? ''

    const rows = price.lines.map((l) => {
      const d = price.detail?.find((x) => x.lineCode === l.code)
      const note = d ? detailText(d, catalog, lang) : ''
      return h('tr', {},
        h('td', {}, l.name || t.item, note ? h('span', { class: 'detail-note' }, note) : null),
        h('td', { class: 'num' }, amt(l.amount.amountMinor)),
      )
    })

    const vals = Object.values(cfg.values)
    const valuesEl = vals.length
      ? h('div', { class: 'values' },
          h('h4', {}, t.valuesTitle),
          h('dl', { class: 'summary' }, ...vals.flatMap((v) => [
            h('dt', {}, v.name),
            h('dd', {}, `${formatNumber({ scaled: v.value, scale: v.scale }, lang)}${v.unit ? ` ${v.unit}` : ''}`),
          ])))
      : null

    let traceBody: Child = null
    if (traceOpen) {
      if (price.trace) {
        traceBody = h('div', { id: 'price-trace-panel', class: 'trace' },
          h('ol', { class: 'trace-list' },
            ...price.trace.entries.map((entry) => {
              const label = entry.line ? (entry.label || t.traceAdjustment) : t.traceSubtotal
              const cause = traceCauseText(entry, region, lang)
              const showCause = cause.toLowerCase() !== label.toLowerCase()
              const deriv = traceDerivation(entry, catalog, decimals, lang)
              return h('li', {},
                h('div', {},
                  h('span', { class: 'trace-label' }, label),
                  showCause ? h('span', { class: 'detail-note' }, cause) : null,
                  deriv ? h('span', { class: 'detail-note' }, deriv) : null,
                ),
                h('span', { class: 'num trace-amt' }, amt(entry.amount.amountMinor)),
              )
            }),
            h('li', { class: 'trace-total' },
              h('span', {}, t.traceTotalLabel),
              h('span', { class: 'num' }, amt(price.total.amountMinor)),
            ),
          ),
          price.trace.truncated || price.trace.total.truncated ? h('p', { class: 'hint' }, t.traceTruncated) : null,
          price.trace.total.floored ? h('p', { class: 'hint' }, t.traceFloored) : null,
        )
      } else {
        traceBody = h('div', { id: 'price-trace-panel', class: 'trace' }, h('p', { class: 'hint' }, t.tracePending))
      }
    }

    const traceEl = h('div', { class: 'trace-wrap' },
      h('button', {
        type: 'button',
        class: 'trace-toggle',
        'data-focus': 'trace-toggle',
        'aria-expanded': String(traceOpen),
        'aria-controls': 'price-trace-panel',
        onclick: onToggleTrace,
      }, t.traceToggle),
      traceBody,
    )

    return h('div', { class: 'breakdown-body' },
      h('table', { class: 'price-table' },
        h('caption', { class: 'sr-only' }, t.priceLines),
        h('thead', { class: 'sr-only' }, h('tr', {}, h('th', { scope: 'col' }, t.item), h('th', { scope: 'col' }, t.amount))),
        h('tbody', {}, ...rows),
      ),
      valuesEl,
      traceEl,
    )
  }

  dispose(): void {
    this.#disposed = true
    this.#cancel()
  }
}

export const create = (host: PriceDetailsHost): PriceDetailsUi => new PriceDetailsUi(host)
