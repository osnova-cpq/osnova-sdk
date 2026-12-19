// <osnova-configurator>: the whole buyer flow (steps, questions, reasons, price, pictures, quote request) in one custom element
// built on @osnova-cpq/client. It holds the buyer's inputs in memory only (no cookies, no storage, rule 280) and decides nothing:
// availability, reasons, defaults, completeness and every amount come from engine replies (rules 2, 56).
import {
  createOsnova,
  formatScaled,
  InvalidAnswerError,
  OsnovaError,
  errorInfo,
  type AnswerValue,
  type Catalog,
  type Configuration,
  type EvaluateResponse,
  type HydratedOption,
  type HydratedReason,
  type Session,
} from '@osnova-cpq/client'
import { deviceToday, daysFromIso, hmFromMinutes, isoFromDays, minutesFromHm } from '@osnova-cpq/client/dates'
import { formatMoney, parseDecimal } from '@osnova-cpq/client/format'
import { linkFromConfiguration, parseLink, toLink, type LinkState } from '@osnova-cpq/client/link'
import { resolveOption, type ResolveAnswer, type ResolveOptionResult, type ResolvePatchEntry } from '@osnova-cpq/client/resolve'
import { h, type Child } from './dom'
import type { OsnovaChangeDetail, OsnovaCompleteDetail, OsnovaErrorDetail, OsnovaQuoteRequestedDetail } from './events'
import { buildSteps, questionsOf, statusOf, stepStatus, type Question, type Step } from './model'
import { checkBuyer, quoteBody, sendQuoteRequest, type Buyer } from './quote'
import { settledSelections } from './settled'
import type { BasketHost, BasketUi } from './basket'
import { applyStyles } from './styles'
import { errorSentence, fill, strings, type Lang, type Strings } from './strings'
import { Drawing, hasDrawing, type DrawingEngine, type DrawingLoader, type DrawingState, type DrawingView } from './drawing'
import { hasPictures, onScreenViews, Pictures, type Drawn, type Resolver, type ResolverLoader } from './visuals'

const REVIEW = 'review'
const freshQuote = (sent: string | null = null) => ({ open: false, touched: false, sending: false, error: null as string | null, sent })
const DEBOUNCE_MS = 300
const ATTRIBUTES = ['catalog', 'key', 'api', 'assets', 'quotes', 'locale', 'currency', 'region', 'link', 'quantity', 'basket'] as const

/** The address of a sibling service: `https://api.example.com` → `https://quotes.example.com`. Null when the host has no `api.` label. */
export function siblingUrl(api: string, label: 'quotes' | 'assets'): string | null {
  try {
    const u = new URL(api)
    if (!u.hostname.startsWith('api.')) return null
    u.hostname = `${label}.${u.hostname.slice(4)}`
    return u.origin
  } catch {
    return null
  }
}

/** The properties that have a setter: what a page may set on the element before it is defined. */
const UPGRADABLE = ['catalog', 'key', 'api', 'assets', 'quotes', 'locale', 'currency', 'region', 'link', 'basket']

/** The classic-script build and the ESM build both put their sibling files (`visuals.js`, `drawing.js`, `basket.js`) next to the script that loaded them. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sibling = async (file: string): Promise<any> => {
  if (!scriptBase) throw new Error(`no base address for ${file}`)
  return import(/* @vite-ignore */ new URL(`./${file}`, scriptBase).href)
}
function defaultResolverLoader(): ResolverLoader {
  return async () => (await sibling('visuals.js')).load()
}
/** The drawing engine is `drawing.js` (with its Wasm) beside the script, fetched only for a catalog with `product_drawing`. */
export function defaultDrawingLoader(): DrawingLoader {
  return async () => (await sibling('drawing.js')).load()
}
/** The basket is `basket.js` beside the script, fetched only by a page that sets `basket`. */
export type BasketLoader = () => Promise<{ create: (host: BasketHost) => BasketUi }>
const defaultBasketLoader = (): BasketLoader => () => sibling('basket.js')
let scriptBase = ''
/** Set once by the entry module: the address of the file this code was loaded from. */
export function setScriptBase(url: string): void {
  scriptBase = url
}

export class OsnovaConfiguratorElement extends HTMLElement {
  static observedAttributes = ATTRIBUTES

  /** For tests and special hosts: the `fetch` the element uses (default: the page's). */
  fetch: typeof fetch | undefined
  /** For tests and special hosts: how the picture resolver is loaded (default: `visuals.js` beside the script). */
  resolverLoader: ResolverLoader | undefined
  /** For tests and special hosts: how the drawing engine is loaded (default: `drawing.js` beside the script). */
  drawingLoader: DrawingLoader | undefined
  /** For tests and special hosts: how the basket file is loaded (default: `basket.js` beside the script). */
  basketLoader: BasketLoader | undefined

  readonly #root: ShadowRoot
  readonly #view: HTMLElement
  #connected = false
  #run = 0
  #phase: 'idle' | 'loading' | 'ready' | 'failed' = 'idle'
  #failure: { message: string; retry: boolean } | null = null
  #catalog: Catalog | null = null
  #session: Session | null = null
  #pictures: Pictures | null = null
  #drawing: Drawing | null = null
  #drawViews: DrawingView[] | 'failed' | null = null
  #drawView: string | null = null
  #drawn: { key: string; state: DrawingState | null } = { key: '', state: null }
  #drawToken = 0
  #config: Configuration | null = null
  #hidden = new Set<string>()
  #step: string | null = null
  #wasComplete = false
  #lastLink = ''
  /** Questions a `d=1` link left without an answer on purpose: no default fills them (feature 044, as the storefront does). */
  #leftEmpty: string[] | null = null
  #answers: Record<string, AnswerValue> = {}
  #finished = new Set<string>()
  #pending = new Map<string, string | string[]>()
  #drafts = new Map<string, string>()
  #problems = new Map<string, string>()
  #contextOverride: { region?: string; currency?: string } = {}
  #buyer: Buyer = { name: '', phone: '', email: '', comment: '', quantity: '1' }
  #quote = freshQuote()
  #figure: { key: string; drawn: Drawn | null } = { key: '', drawn: null }
  #view_: number | null = null
  #paintToken = 0
  #resolveAfter: number | null = null
  #bm: BasketUi | null = null
  #bmLoading = false
  #copied: 0 | 1 | 2 = 0
  #unblock: { key: string; phase: 'loading' | 'done' | 'error'; result?: ResolveOptionResult } | null = null

  constructor() {
    super()
    this.#root = this.attachShadow({ mode: 'open', delegatesFocus: true })
    applyStyles(this.#root)
    this.#view = document.createElement('div')
    this.#view.className = 'root'
    this.#view.setAttribute('part', 'root')
    this.#root.append(this.#view)
  }

  // ---- attributes and properties -------------------------------------------------------------------------------------------------

  get catalog(): string { return this.getAttribute('catalog') ?? '' }
  set catalog(v: string) { this.setAttribute('catalog', v) }
  /** The publishable key (`osn_pk_…`). A secret or authoring key is refused and never sent. */
  get key(): string { return this.getAttribute('key') ?? '' }
  set key(v: string) { this.setAttribute('key', v) }
  /** Base URL of the evaluation Worker. */
  get api(): string { return this.getAttribute('api') ?? '' }
  set api(v: string) { this.setAttribute('api', v) }
  /** Base URL of the asset Worker (default: derived from `api`). */
  get assets(): string { return this.getAttribute('assets') ?? '' }
  set assets(v: string) { this.setAttribute('assets', v) }
  /** Base URL of the quote Worker (default: derived from `api`); without one the quote button is not drawn. */
  get quotes(): string { return this.getAttribute('quotes') ?? '' }
  set quotes(v: string) { this.setAttribute('quotes', v) }
  get locale(): string { return this.getAttribute('locale') ?? '' }
  set locale(v: string) { this.setAttribute('locale', v) }
  get currency(): string { return this.getAttribute('currency') ?? '' }
  set currency(v: string) { this.setAttribute('currency', v) }
  get region(): string { return this.getAttribute('region') ?? '' }
  set region(v: string) { this.setAttribute('region', v) }
  /** An initial link state: the query string of `@osnova-cpq/client/link` (`s=1.2,2.5&n=1.100&cur=EUR`), read when the element starts. */
  get link(): string { return this.getAttribute('link') ?? '' }
  set link(v: string) { this.setAttribute('link', v) }

  /** Several configurations in one quote request: the basket is drawn on the review step (opt-in). */
  get basket(): boolean { return this.hasAttribute('basket') }
  set basket(v: boolean) { this.toggleAttribute('basket', v) }

  /** The newest confirmed configuration, or null before the first reply. */
  get configuration(): Configuration | null { return this.#config }
  /** The current configuration as a link query string (no text answers), or '' before the first reply. */
  get currentLink(): string { return this.#linkText() }

  /** Forget every answer and start again with the catalog's defaults. */
  reset(): void {
    this.#answers = {}
    this.#leftEmpty = null
    this.#finished.clear()
    this.#drafts.clear()
    this.#problems.clear()
    this.#pending.clear()
    this.#quote = freshQuote()
    this.#unblock = null
    if (this.#catalog) void this.#startSession(this.#catalog, null)
  }

  connectedCallback(): void {
    // a page may set a property before the element is defined (the hosted loader defines it a moment after its own tag): that
    // own property would hide the setter below, so it is taken off and set again
    for (const name of UPGRADABLE) {
      if (!Object.prototype.hasOwnProperty.call(this, name)) continue
      const self = this as unknown as Record<string, unknown>
      const value = self[name]
      delete self[name]
      self[name] = value
    }
    this.#connected = true
    if (this.#phase === 'idle') void this.#start()
  }

  disconnectedCallback(): void {
    this.#connected = false
    this.#run++
    this.#dispose()
    this.#phase = 'idle'
  }

  attributeChangedCallback(name: string, oldValue: string | null, value: string | null): void {
    if (!this.#connected || oldValue === value) return
    if (name === 'locale') {
      this.#render()
      return
    }
    if (name === 'currency' || name === 'region') {
      this.#contextOverride = {}
      if (this.#catalog && this.#phase === 'ready') void this.#startSession(this.#catalog, null)
      this.#bm?.refresh()
      return
    }
    if (name === 'quantity') return
    if (name === 'basket') {
      if (this.#catalog && this.#phase === 'ready') {
        if (this.hasAttribute('basket')) this.#loadBasket(this.#catalog)
        else { this.#bm?.dispose(); this.#bm = null; this.#render() }
      }
      return
    }
    // another catalog, key, address or starting link: a new start (a microtask later, so several attributes set together start once)
    if (this.#resolveAfter === null) this.#resolveAfter = window.setTimeout(() => { this.#resolveAfter = null; void this.#start() }, 0)
  }

  // ---- language ------------------------------------------------------------------------------------------------------------------

  get #lang(): Lang {
    const l = this.locale || document.documentElement.lang || ''
    return l.toLowerCase().startsWith('uk') ? 'uk' : 'en'
  }
  get #t(): Strings { return strings(this.#lang) }

  // ---- loading -------------------------------------------------------------------------------------------------------------------

  /** Every request carries no cookies and no credentials of the page (rule 280), whatever fetch the page gave. */
  get #fetchFn(): typeof fetch {
    const base = this.fetch ?? ((...a: Parameters<typeof fetch>) => globalThis.fetch(...a))
    return (input, init) => base(input, { ...init, credentials: 'omit', referrerPolicy: 'no-referrer' })
  }

  #dispose(): void {
    this.#session?.destroy()
    this.#session = null
    this.#pictures?.dispose()
    this.#pictures = null
    this.#drawing?.dispose()
    this.#drawing = null
    this.#bm?.dispose()
    this.#bm = null
    this.#bmLoading = false
    this.#drawViews = null
    this.#drawView = null
    this.#drawn = { key: '', state: null }
    this.#drawToken++
    this.#config = null
  }

  #emit<T>(name: string, detail: T): void {
    this.dispatchEvent(new CustomEvent<T>(name, { detail, bubbles: true, composed: true }))
  }

  #fail(code: string, during: OsnovaErrorDetail['during'], status = 0, show = true): void {
    const message = errorSentence(code, this.#lang)
    if (show) {
      this.#phase = 'failed'
      this.#failure = { message, retry: errorInfo(code).retryable }
      this.#render()
    }
    this.#emit<OsnovaErrorDetail>('osnova-error', { code, message, retryable: errorInfo(code).retryable, status, during })
  }

  #setupProblem(text: string, code: string): void {
    this.#phase = 'failed'
    this.#failure = { message: text, retry: false }
    this.#render()
    this.#emit<OsnovaErrorDetail>('osnova-error', { code, message: text, retryable: false, status: 0, during: 'setup' })
  }

  #wasmFailed(during: 'drawing' | 'visuals', message: string): void {
    this.#emit<OsnovaErrorDetail>('osnova-error', { code: 'WASM_LOAD_FAILED', message, retryable: false, status: 0, during })
  }

  async #start(): Promise<void> {
    const run = ++this.#run
    this.#dispose()
    this.#answers = {}
    this.#finished.clear()
    this.#drafts.clear()
    this.#problems.clear()
    this.#pending.clear()
    this.#hidden = new Set()
    this.#step = null
    this.#wasComplete = false
    this.#lastLink = ''
    this.#leftEmpty = null
    this.#contextOverride = {}
    this.#quote = freshQuote()
    this.#unblock = null
    const t = this.#t
    if (!this.catalog) return this.#setupProblem(t.missingCatalog, 'CATALOG_REQUIRED')
    if (!this.api) return this.#setupProblem(t.missingApi, 'API_REQUIRED')
    // a secret or authoring key must never reach a browser: refuse it before any request
    if (this.key && !/^osn_pk_[A-Za-z0-9_-]+$/.test(this.key)) return this.#setupProblem(t.keyNotPublishable, 'KEY_KIND_NOT_ALLOWED')
    this.#phase = 'loading'
    this.#render()
    try {
      const fetchFn = this.#fetchFn
      const osnova = createOsnova({
        baseUrl: this.api,
        assetUrl: this.assets || siblingUrl(this.api, 'assets') || this.api,
        ...(this.key ? { apiKey: this.key } : {}),
        fetch: fetchFn,
      })
      const link = this.link ? parseLink(this.link.replace(/^\?/, '')) : null
      let catalog: Catalog | null = null
      if (link?.state.version) catalog = await osnova.catalog(link.state.version).catch(() => null)
      catalog ??= await osnova.catalog(this.catalog)
      if (run !== this.#run) return
      this.#catalog = catalog
      this.#step = link?.state.step ?? null
      // a link made for another version carries indexes of that version: its choices do not apply here
      const usable = link && (!link.state.version || link.state.version === catalog.version)
      await this.#startSession(catalog, usable ? link.state : link ? { ...link.state, selections: [], numbers: [], finished: [], version: null, defaults: false } : null)
    } catch (e) {
      if (run !== this.#run) return
      const code = e instanceof OsnovaError ? e.code : 'INTERNAL'
      this.#fail(code, 'load', (e as { status?: number }).status ?? 0)
    }
  }

  async #startSession(catalog: Catalog, link: LinkState | null): Promise<void> {
    const run = this.#run
    this.#session?.destroy()
    const doc = catalog.document
    const pick = (wanted: string | undefined, list: { code: string }[]) => (wanted && list.some((x) => x.code === wanted) ? wanted : list[0]?.code ?? '')
    const region = pick(this.#contextOverride.region ?? (this.region || link?.region || undefined), doc.regions)
    const currency = pick(this.#contextOverride.currency ?? (this.currency || link?.currency || undefined), doc.currencies)
    if (link) this.#answersFromLink(catalog, link)
    // `d=1`: the link already holds the defaults; a question it leaves without an answer stays so
    if (link?.defaults) this.#leftEmpty = doc.features.map((f) => f.code).filter((code) => this.#answers[code] === undefined)
    const hasDate = (doc.numbers ?? []).some((n) => n.display === 'date')
    const session = catalog.session({
      region,
      currency,
      want: ['domains', 'price', 'why'],
      ...(this.#leftEmpty ? { leftEmpty: this.#leftEmpty } : { applyDefaults: true }),
      explainAnswered: true,
      quantity: 1,
      ...(hasDate ? { today: deviceToday() } : {}),
      initialAnswers: { ...this.#answers },
      initialFinished: [...this.#finished],
    })
    this.#session = session
    if (hasPictures(catalog) && !this.#pictures) this.#pictures = new Pictures(catalog, this.resolverLoader ?? defaultResolverLoader(), this.#fetchFn, () => this.#wasmFailed('visuals', this.#t.pictureFailed))
    if (hasDrawing(catalog) && !this.#drawing) this.#drawing = new Drawing(catalog, this.drawingLoader ?? defaultDrawingLoader(), () => this.#wasmFailed('drawing', this.#t.drawingFailed))
    if (this.hasAttribute('basket')) this.#loadBasket(catalog)
    this.#hidden = new Set(this.#conditional(catalog))
    session.subscribe((cfg) => {
      if (this.#session === session && run === this.#run) this.#onConfig(cfg)
    })
    this.#phase = 'ready'
    this.#render()
    try {
      await session.evaluate()
    } catch (e) {
      this.#evaluateFailed(e, session)
    }
  }

  #loadBasket(catalog: Catalog): void {
    if (this.#bm || this.#bmLoading) return
    this.#bmLoading = true
    const run = this.#run
    ;(this.basketLoader ?? defaultBasketLoader())().then((mod) => {
      if (run !== this.#run || this.#catalog !== catalog) return
      this.#bmLoading = false
      this.#bm = mod.create(this.#basketHost(catalog))
      this.#render()
    }, () => {
      if (run !== this.#run) return
      this.#bmLoading = false
      this.#banner = errorSentence('NETWORK', this.#lang)
      this.#render()
    })
  }

  #basketHost(catalog: Catalog): BasketHost {
    const el = this
    return {
      catalog,
      get lang() { return el.#lang },
      get t() { return el.#t },
      session: () => el.#session,
      config: () => el.#config,
      restore: (answers, finished) => {
        el.#answers = { ...answers }
        el.#finished = new Set(finished)
        el.#leftEmpty = null
        el.#drafts.clear()
        el.#problems.clear()
        el.#pending.clear()
        el.#unblock = null
        el.#step = el.#steps()[0]?.id ?? REVIEW
        void el.#startSession(catalog, null)
      },
      money: (m) => formatMoney(m.amountMinor, m.currency, el.#lang, { decimals: m.fractionDigits }),
      render: () => el.#render(),
      el,
      fail: (e) => {
        const code = e instanceof OsnovaError ? e.code : 'INTERNAL'
        el.#fail(code, 'evaluate', (e as { status?: number }).status ?? 0, false)
        el.#banner = errorSentence(code, el.#lang)
        el.#render()
      },
    }
  }

  #answersFromLink(catalog: Catalog, link: LinkState): void {
    const byFeature = new Map<string, string[]>()
    for (const [f, o] of link.selections) {
      const feature = catalog.featureByIdx(f)
      const option = catalog.optionByIdx(o)
      if (feature && option) byFeature.set(feature.code, [...(byFeature.get(feature.code) ?? []), option.code])
    }
    for (const [code, options] of byFeature) this.#answers[code] = catalog.feature(code)?.kind === 'multi_choice' ? options : (options[0] as string)
    for (const [n, v] of link.numbers) {
      const q = catalog.numberByIdx(n)
      if (q) this.#answers[q.code] = v
    }
    for (const f of link.finished) {
      const feature = catalog.featureByIdx(f)
      if (feature) this.#finished.add(feature.code)
    }
  }

  /** Before the first reply every question the catalog marks as conditional stays out, so a follow-up never flashes and goes. */
  #conditional(catalog: Catalog): string[] {
    const doc = catalog.document
    return [
      ...doc.features.filter((f) => f.visible_when).map((f) => f.code),
      ...(doc.numbers ?? []).filter((n) => n.visible_when).map((n) => n.code),
      ...(doc.texts ?? []).filter((x) => x.visible_when).map((x) => x.code),
    ]
  }

  #evaluateFailed(e: unknown, session: Session): void {
    if (this.#session !== session) return
    if ((e as { code?: string })?.code === 'ABORTED') return
    if (e instanceof InvalidAnswerError) return
    const code = e instanceof OsnovaError ? e.code : 'INTERNAL'
    // a refused question stays beside its own field; anything else is shown above the questions and the last good price stays
    this.#fail(code, 'evaluate', (e as { status?: number }).status ?? 0, this.#config === null)
    if (this.#config !== null) { this.#banner = errorSentence(code, this.#lang); this.#render() }
  }
  #banner: string | null = null

  #onConfig(cfg: Configuration): void {
    const catalog = this.#catalog
    if (!catalog) return
    this.#config = cfg
    this.#banner = null
    this.#copied = 0
    if (this.#session && this.#session.inFlightCount === 0) this.#pending.clear()
    if (cfg.status === 'valid') {
      this.#hidden = new Set([...cfg.hidden.features, ...cfg.hidden.numbers, ...cfg.hidden.texts])
    }
    const steps = this.#steps()
    if (this.#step !== REVIEW && !steps.some((s) => s.id === this.#step)) this.#step = steps[0]?.id ?? REVIEW
    this.#render()
    const link = this.#linkText()
    this.#emit<OsnovaChangeDetail>('osnova-change', { configuration: cfg, complete: cfg.complete, link })
    if (cfg.complete && !this.#wasComplete) {
      const total = cfg.price?.total
      this.#emit<OsnovaCompleteDetail>('osnova-complete', {
        configuration: cfg,
        link,
        total: total ? { currency: total.currency, minor: total.amountMinor.toString(), formatted: formatMoney(total.amountMinor, total.currency, this.#lang, { decimals: total.fractionDigits }) } : null,
      })
    }
    this.#wasComplete = cfg.complete
    this.#lastLink = link
  }

  #linkText(): string {
    if (!this.#config || !this.#catalog || this.#config.status !== 'valid') return this.#lastLink
    const s = this.#session
    return toLink(linkFromConfiguration(this.#catalog, this.#config, { currency: s?.options.currency ?? null, region: s?.options.region ?? null, step: this.#step && this.#step !== REVIEW ? this.#step : null, defaults: true }))
  }

  #steps(): Step[] {
    return this.#catalog ? buildSteps(this.#catalog, (code) => this.#hidden.has(code)) : []
  }

  // ---- answering -----------------------------------------------------------------------------------------------------------------

  #send(code: string, value: AnswerValue, debounceMs?: number): void {
    const session = this.#session
    if (!session) return
    this.#unblock = null
    if (value === null || value === undefined) delete this.#answers[code]
    else this.#answers[code] = value
    session.answer({ [code]: value }, debounceMs ? { debounceMs } : undefined).catch((e) => this.#evaluateFailed(e, session))
  }

  async #resolveBlocked(featureCode: string, optionCode: string): Promise<void> {
    const catalog = this.#catalog
    const session = this.#session
    const cfg = this.#config
    if (!catalog || !session || !cfg || !catalog.transport) return
    const key = `${featureCode}:${optionCode}`
    const run = this.#run
    this.#unblock = { key, phase: 'loading' }
    this.#render()
    try {
      const defaulted = new Map<string, string[]>()
      for (const d of cfg.defaultsApplied) defaulted.set(d.feature, [...(defaulted.get(d.feature) ?? []), d.option])
      const answers: ResolveAnswer[] = []
      for (const f of cfg.featureList) {
        const sel = [...f.selected, ...(defaulted.get(f.code) ?? []).filter((o) => !f.selected.includes(o))]
        if (sel.length === 0) continue
        answers.push(f.kind === 'multi_choice' ? { question: f.code, options: sel } : { question: f.code, option: sel[0]! })
      }
      const numbers: [number, number][] = []
      for (const n of catalog.document.numbers ?? []) {
        const v = this.#answers[n.code]
        if (typeof v === 'number') numbers.push([n.idx, v])
      }
      const texts: [number, string][] = []
      for (const x of catalog.document.texts ?? []) {
        const v = this.#answers[x.code]
        if (typeof v === 'string' && v !== '') texts.push([x.idx, v])
      }
      const hasDate = (catalog.document.numbers ?? []).some((n) => n.display === 'date')
      const result = await resolveOption({
        document: catalog.document,
        rulesetVersion: catalog.version,
        region: session.options.region,
        currency: session.options.currency,
        questionCode: featureCode,
        optionCode,
        answers,
        finished: [...this.#finished],
        ...(this.#leftEmpty ? { leftEmpty: this.#leftEmpty.filter((c) => !this.#hidden.has(c)) } : {}),
        ...(numbers.length ? { numbers } : {}),
        ...(texts.length ? { texts } : {}),
        ...(hasDate ? { today: deviceToday() } : {}),
        initialReply: cfg.raw,
        complete: false,
        evaluate: (req) => catalog.transport!.post<EvaluateResponse>('/v1/evaluate', req),
      })
      if (run !== this.#run || this.#unblock?.key !== key) return
      this.#unblock = { key, phase: 'done', result }
      this.#render()
    } catch {
      if (run !== this.#run || this.#unblock?.key !== key) return
      this.#unblock = { key, phase: 'error' }
      this.#render()
    }
  }

  #applyUnblock(result: Extract<ResolveOptionResult, { status: 'resolved' }>): void {
    const session = this.#session
    if (!session) return
    const batch: Record<string, AnswerValue> = {}
    for (const entry of result.patch) {
      const val: AnswerValue = entry.options !== undefined ? [...entry.options] : (entry.option ?? null)
      if (val === null) delete this.#answers[entry.question]
      else {
        this.#answers[entry.question] = val
        this.#pending.set(entry.question, val as string | string[])
      }
      batch[entry.question] = val
    }
    this.#unblock = null
    this.#render()
    session.answer(batch).catch((e) => this.#evaluateFailed(e, session))
  }

  #choose(code: string, option: string): void {
    this.#pending.set(code, option)
    this.#render()
    this.#send(code, option)
  }

  #toggle(code: string, option: string): void {
    const now = this.#pending.get(code) ?? this.#config?.features[code]?.selected ?? []
    const list = Array.isArray(now) ? now : [now]
    const next = list.includes(option) ? list.filter((o) => o !== option) : [...list, option]
    this.#pending.set(code, next)
    this.#render()
    this.#send(code, next)
    if (next.length === 0) this.#finish(code, true)
  }

  #finish(code: string, on: boolean): void {
    const session = this.#session
    if (!session) return
    if (on) this.#finished.add(code)
    else this.#finished.delete(code)
    ;(on ? session.finish(code) : session.unfinish(code)).catch((e) => this.#evaluateFailed(e, session))
  }

  #numberInput(code: string, text: string): void {
    const catalog = this.#catalog
    const q = catalog?.number(code)
    if (!q) return
    this.#drafts.set(code, text)
    if (text.trim() === '') {
      this.#problems.delete(code)
      this.#send(code, null)
      return
    }
    const t = this.#t
    let value: number | null = null
    if (q.display === 'date') value = daysFromIso(text)
    else if (q.display === 'time') value = minutesFromHm(text)
    else {
      const r = parseDecimal(text, q.scale, this.#lang)
      if (r.ok && r.scaled >= BigInt(Number.MIN_SAFE_INTEGER) && r.scaled <= BigInt(Number.MAX_SAFE_INTEGER)) value = Number(r.scaled)
    }
    if (value === null) {
      this.#problems.set(code, q.display === 'date' ? t.dateReal : q.display === 'time' ? t.timeReal : q.scale === 0 ? t.numberDigits : fill(t.numberDigitsScale, { scale: q.scale }))
      this.#render()
      return
    }
    this.#problems.delete(code)
    this.#send(code, value, DEBOUNCE_MS)
  }

  #textInput(code: string, text: string): void {
    this.#drafts.set(code, text)
    this.#send(code, text === '' ? null : text, DEBOUNCE_MS)
    this.#render()
  }

  #go(step: string): void {
    this.#step = step
    this.#render()
    this.#root.querySelector<HTMLElement>('[data-focus="top"]')?.focus()
    if (this.#config) this.#lastLink = this.#linkText()
  }

  // ---- rendering -----------------------------------------------------------------------------------------------------------------

  #render(): void {
    const view = this.#view
    const active = this.#root.activeElement as (HTMLElement & { selectionStart?: number | null; selectionEnd?: number | null }) | null
    const focusKey = active?.getAttribute?.('data-focus') ?? null
    const caret = active && typeof active.selectionStart === 'number' ? [active.selectionStart, active.selectionEnd ?? active.selectionStart] : null
    const t = this.#t
    view.lang = this.#lang
    if (this.#phase === 'idle') view.replaceChildren()
    else if (this.#phase === 'loading') view.replaceChildren(h('p', { role: 'status' }, t.loading))
    else if (this.#phase === 'failed') view.replaceChildren(h('p', { role: 'alert', class: 'error' }, this.#failure?.message ?? t.loadFailed))
    else view.replaceChildren(...this.#main())
    if (focusKey) {
      const el = this.#root.querySelector<HTMLElement & { setSelectionRange?: (a: number, b: number) => void }>(`[data-focus="${focusKey}"]`)
      if (el && el !== active) {
        el.focus()
        if (caret) try { el.setSelectionRange?.(caret[0] as number, caret[1] as number) } catch { /* not a text field */ }
      }
    }
    this.#paintPictures()
    this.#paintDrawing()
  }

  #main(): Node[] {
    const catalog = this.#catalog
    if (!catalog) return []
    const t = this.#t
    const steps = this.#steps()
    const current = this.#step === REVIEW ? REVIEW : steps.find((s) => s.id === this.#step)?.id ?? steps[0]?.id ?? REVIEW
    const index = current === REVIEW ? steps.length : steps.findIndex((s) => s.id === current)
    const items = [...steps.map((s, i) => ({ id: s.id, title: s.title || t.reviewTitle, status: stepStatus(s, this.#config, catalog) as string, i })), { id: REVIEW, title: t.reviewTitle, status: this.#config?.complete ? 'done' : 'todo', i: steps.length }]
    const showStepper = items.length > 2 || (items.length === 2 && steps[0]?.title !== '')
    const body = current === REVIEW ? this.#reviewBody(steps) : this.#stepBody(steps[index] as Step)
    const aside = this.#aside(steps, index)
    const last = index >= items.length - 1
    const nav = h('div', { class: 'nav' },
      h('button', { type: 'button', class: 'btn', part: 'button', 'data-focus': 'back', disabled: index <= 0, onclick: () => this.#go(items[index - 1]?.id ?? REVIEW) }, t.back),
      last ? null : h('button', { type: 'button', class: 'btn primary', part: 'button primary', 'data-focus': 'next', onclick: () => this.#go(items[index + 1]?.id ?? REVIEW) }, index === items.length - 2 ? t.review : t.next))
    return [
      showStepper ? h('nav', { 'aria-label': t.steps, part: 'stepper' }, h('ol', { class: 'stepper' }, ...items.map((it) => h('li', {}, h('button', { type: 'button', class: 'step', part: 'step', 'data-status': it.status, 'data-focus': `step-${it.id}`, ...(it.id === current ? { 'aria-current': 'step' } : {}), onclick: () => this.#go(it.id) }, it.title))))) : null,
      this.#banner ? h('p', { role: 'alert', class: 'error' }, this.#banner) : null,
      h('div', { class: 'layout has-aside' }, h('div', { class: 'main' }, h('h2', { tabindex: '-1', 'data-focus': 'top' }, current === REVIEW ? t.reviewTitle : (steps[index]?.title || t.price)), body, nav), aside),
    ].filter((n): n is HTMLElement => n !== null)
  }

  #stepBody(step: Step): Node {
    const catalog = this.#catalog as Catalog
    const out: Node[] = []
    if (step.help) out.push(h('p', { class: 'help' }, step.help))
    for (const sec of step.sections) {
      out.push(h('section', {}, sec.title ? h('h3', {}, sec.title) : null, sec.help ? h('p', { class: 'help' }, sec.help) : null,
        ...sec.groups.map((g) => h('div', { class: 'questions' }, g.title && g.title !== sec.title ? h('h4', {}, g.title) : null, g.help ? h('p', { class: 'help' }, g.help) : null, ...g.questions.map((q) => this.#question(q, catalog))))))
    }
    return h('div', { class: 'questions' }, ...out)
  }

  #question(q: Question, catalog: Catalog): Node {
    return q.kind === 'feature' ? this.#featureQuestion(q, catalog) : q.kind === 'number' ? this.#numberQuestion(q.code, catalog) : this.#textQuestion(q.code, q.control, catalog)
  }

  #reasonText(r: HydratedReason | undefined, catalog: Catalog): string {
    const t = this.#t
    if (!r) return t.reasonOther
    const name = (feature: string, option: string | null) => (option ? catalog.option(feature, option)?.name : undefined) ?? catalog.feature(feature)?.name ?? ''
    switch (r.kind) {
      case 'EXCLUDED_BY_SELECTION': return r.byOption ? fill(t.reasonExcludedBy, { name: name(r.byFeature, r.byOption) }) : t.reasonNoCompatible
      case 'REQUIRED_BY_SELECTION': return r.byOption ? fill(t.reasonRequiredBy, { name: name(r.byFeature, r.byOption) }) : t.reasonNoCompatible
      case 'NO_COMPATIBLE_OPTION': return t.reasonNoCompatible
      case 'MAX_REACHED': return t.reasonMax
      // a rule the catalog author wrote words its own reason; the engine's text is shown as authored (it is catalog content, not a server error)
      case 'EXCLUDED_BY_NUMBER': case 'REQUIRED_BY_NUMBER': case 'EXCLUDED_BY_FORMULA': case 'REQUIRED_BY_FORMULA': return r.message || t.reasonOther
      default: return t.reasonOther
    }
  }

  #featureQuestion(q: Extract<Question, { kind: 'feature' }>, catalog: Catalog): Node {
    const t = this.#t
    const f = catalog.feature(q.code)
    const state = this.#config?.features[q.code]
    if (!f || !state) return h('div')
    const selected = (() => { const p = this.#pending.get(q.code); return p === undefined ? state.selected : Array.isArray(p) ? p : [p] })()
    const status = statusOf(q, this.#config, catalog)
    const idx = f.idx
    const only = f.kind === 'single_choice' && f.options.length === 1 && selected.length === 1
    if (only) return h('div', { class: 'question', part: 'question', 'data-status': status }, h('span', { class: 'help' }, `${f.name}: `), h('strong', {}, state.optionList[0]?.name ?? ''))
    const rows: Node[] = []
    const described = `q${idx}-msg`
    const unblockPanel = (featureCode: string, optionCode: string): Node | null => {
      const key = `${featureCode}:${optionCode}`
      const u = this.#unblock
      if (!u || u.key !== key) {
        return h('button', { type: 'button', class: 'btn unblock-btn', part: 'button', 'data-unblock': key, onclick: () => void this.#resolveBlocked(featureCode, optionCode) }, t.unblockAction)
      }
      if (u.phase === 'loading') return h('div', { class: 'unblock-box', role: 'status', 'data-unblock-panel': key }, t.unblockChecking)
      const cancelBtn = h('button', { type: 'button', class: 'btn', part: 'button', 'data-unblock-cancel': key, onclick: () => { this.#unblock = null; this.#render() } }, t.cancel)
      if (u.phase === 'error' || !u.result) {
        return h('div', { class: 'unblock-box', 'data-unblock-panel': key }, h('p', { class: 'error' }, t.unblockFailed), h('div', { class: 'unblock-actions' }, cancelBtn))
      }
      const res = u.result
      if (res.status === 'unresolved') {
        const names = res.blockingNumbers.map((b) => b.name).join(', ')
        const msg = res.reason === 'EXCLUDED_BY_NUMBER' && names ? fill(t.unblockByNumber, { name: names }) : t.unblockUnavailable
        return h('div', { class: 'unblock-box', 'data-unblock-panel': key }, h('p', { class: 'hint' }, msg), h('div', { class: 'unblock-actions' }, cancelBtn))
      }
      const other = res.patch.filter((p) => p.question !== featureCode)
      const shownPatch = other.length > 0 ? other : res.patch
      const line = (p: ResolvePatchEntry) => {
        if (p.action === 'clear') return fill(t.unblockClear, { question: p.questionName })
        const optLabel = p.optionNames?.join(', ') ?? p.optionName ?? p.options?.join(', ') ?? p.option ?? ''
        return p.action === 'change' ? fill(t.unblockChange, { question: p.questionName, option: optLabel }) : fill(t.unblockSet, { question: p.questionName, option: optLabel })
      }
      const decimals = catalog.document.currencies.find((c) => c.code === res.currency)?.decimals
      return h('div', { class: 'unblock-box', 'data-unblock-panel': key },
        h('div', {}, t.unblockIntro),
        h('ul', {}, ...shownPatch.map((p) => h('li', {}, line(p)))),
        res.afterTotalMinor !== null ? h('div', { 'data-unblock-total': key }, fill(t.unblockTotal, { amount: formatMoney(res.afterTotalMinor, res.currency, this.#lang, decimals === undefined ? {} : { decimals }) })) : null,
        h('div', { class: 'unblock-actions' },
          h('button', { type: 'button', class: 'btn primary', part: 'button primary', 'data-unblock-apply': key, onclick: () => this.#applyUnblock(res) }, t.unblockApply),
          cancelBtn))
    }
    const optionRow = (o: HydratedOption, kind: 'radio' | 'checkbox', name: string, onPick: () => void) => {
      const on = selected.includes(o.code)
      const unavailable = o.state === 'unavailable' && !on
      const why = unavailable ? this.#reasonText(o.reasons[0], catalog) : null
      const pic = catalog.option(q.code, o.code)?.picture
      const id = `q${idx}-o${catalog.option(q.code, o.code)?.idx}`
      const input = h('input', { type: kind, id, name, value: o.code, 'data-focus': id, ...(on ? { checked: true } : {}), ...(unavailable ? { 'aria-disabled': 'true' } : {}), ...(why ? { 'aria-describedby': `${id}-why` } : {}),
        onclick: (e) => { if (unavailable) e.preventDefault() },
        onchange: () => { if (!unavailable) onPick() } })
      const label = h('label', { class: 'option', for: id, ...(unavailable ? { 'aria-disabled': 'true', 'data-unavailable': '' } : {}) }, input,
        pic ? h('img', { alt: '', 'data-sha': pic.sha256, hidden: true }) : null,
        h('span', { class: 'text' }, h('span', {}, o.name), why ? h('span', { class: 'why', id: `${id}-why` }, why) : null))
      return unavailable ? h('div', { class: 'option-wrap' }, label, unblockPanel(q.code, o.code)) : label
    }
    if (q.control === 'checkbox') {
      const off = state.optionList[0]
      const on = state.optionList[1]
      if (!off || !on) return h('div')
      const checked = selected.includes(on.code)
      const reason = on.state === 'unavailable' && !checked ? this.#reasonText(on.reasons[0], catalog) : null
      return h('div', { class: 'question', part: 'question', 'data-status': status }, h('label', { class: 'option' },
        h('input', { type: 'checkbox', 'data-focus': `q${idx}-bool`, ...(checked ? { checked: true } : {}), ...(reason ? { 'aria-disabled': 'true' } : {}), onclick: (e) => { if (reason) e.preventDefault() }, onchange: () => { if (!reason) this.#choose(q.code, checked ? off.code : on.code) } }),
        h('span', { class: 'text' }, h('span', {}, f.name), reason ? h('span', { class: 'why' }, reason) : null)))
    }
    let control: Node
    if (q.control === 'dropdown') {
      const select = h('select', { 'data-focus': `q${idx}-sel`, 'aria-label': f.name, onchange: (e) => { const v = (e.target as HTMLSelectElement).value; if (v) this.#choose(q.code, v) } },
        h('option', { value: '', ...(selected.length ? {} : { selected: true }) }, t.chooseOne),
        ...state.optionList.map((o) => { const un = o.state === 'unavailable' && !selected.includes(o.code); return h('option', { value: o.code, ...(selected.includes(o.code) ? { selected: true } : {}), ...(un ? { disabled: true } : {}) }, un ? `${o.name} — ${this.#reasonText(o.reasons[0], catalog)}` : o.name) }))
      control = select
    } else if (q.control === 'checkboxes') {
      for (const o of state.optionList) rows.push(optionRow(o, 'checkbox', `q${idx}`, () => this.#toggle(q.code, o.code)))
      control = h('div', { class: 'options' }, ...rows)
    } else {
      for (const o of state.optionList) rows.push(optionRow(o, 'radio', `q${idx}`, () => this.#choose(q.code, o.code)))
      control = h('div', { class: q.control === 'segmented' ? 'options segmented' : 'options' }, ...rows)
    }
    const isSet = f.kind === 'multi_choice' && f.minSelect !== f.maxSelect
    return h('fieldset', { class: 'question', part: 'question', 'data-status': status, 'aria-describedby': described },
      h('legend', {}, f.name), control,
      isSet ? h('label', { class: 'option hint' }, h('input', { type: 'checkbox', 'data-focus': `q${idx}-fin`, ...(state.isFinished ? { checked: true } : {}), onchange: (e) => this.#finish(q.code, (e.target as HTMLInputElement).checked) }), h('span', {}, this.#lang === 'uk' ? `Вибір «${f.name}» завершено` : `I have finished choosing ${f.name.toLowerCase()}`)) : null,
      h('div', { id: described }, status === 'problem' ? h('p', { class: 'error', role: 'alert' }, t.conflictTitle) : null))
  }

  #numberQuestion(code: string, catalog: Catalog): Node {
    const t = this.#t
    const q = catalog.number(code)
    if (!q) return h('div')
    const n = this.#config?.numbers[code]
    const display = q.display === 'date' || q.display === 'time' || q.display === 'year' ? q.display : 'number'
    const shown = this.#drafts.get(code) ?? (n?.value === undefined ? '' : display === 'date' ? isoFromDays(n.value) ?? '' : display === 'time' ? hmFromMinutes(n.value) ?? '' : formatScaled(n.value, q.scale))
    const engineError = n?.error ? errorSentence(n.error.code, this.#lang) : null
    const problem = this.#problems.get(code) ?? engineError
    const id = `n-${q.idx}`
    const range = display === 'number' || display === 'year' ? (q.min !== undefined && q.max !== undefined ? fill(q.step && q.step !== 1 ? t.numberRangeStep : t.numberRange, { min: formatScaled(q.min, q.scale), max: formatScaled(q.max, q.scale), unit: q.unit ? ` ${q.unit}` : '', step: formatScaled(q.step ?? 1, q.scale) }) : '') : ''
    const status = statusOf({ kind: 'number', code }, this.#config, catalog)
    return h('div', { class: 'question', part: 'question', 'data-status': status },
      h('label', { class: 'field', for: id }, h('span', {}, q.name, q.required ? '' : ` (${t.optional})`),
        h('input', { id, 'data-focus': id, type: display === 'date' ? 'date' : display === 'time' ? 'time' : 'text', ...(display === 'number' || display === 'year' ? { inputmode: q.scale > 0 ? 'decimal' : 'numeric' } : {}), value: shown, ...(problem ? { 'aria-invalid': 'true', 'aria-describedby': `${id}-msg` } : { 'aria-describedby': `${id}-msg` }), oninput: (e) => this.#numberInput(code, (e.target as HTMLInputElement).value) })),
      h('div', { id: `${id}-msg` }, range ? h('p', { class: 'hint' }, range + (q.unit && display !== 'number' ? ` ${q.unit}` : '')) : null, problem ? h('p', { class: 'error', role: 'alert' }, problem) : null))
  }

  #textQuestion(code: string, control: 'input' | 'textarea', catalog: Catalog): Node {
    const t = this.#t
    const q = catalog.text(code)
    if (!q) return h('div')
    const cur = this.#config?.texts[code]
    const shown = this.#drafts.get(code) ?? cur?.value ?? ''
    const problem = cur?.error ? errorSentence(cur.error.code, this.#lang) : null
    const id = `t-${q.idx}`
    const common = { id, 'data-focus': id, ...(q.placeholder ? { placeholder: q.placeholder } : {}), 'aria-describedby': `${id}-msg`, ...(problem ? { 'aria-invalid': 'true' } : {}), oninput: (e: Event) => this.#textInput(code, (e.target as HTMLInputElement).value) }
    const field = control === 'textarea' ? h('textarea', { ...common }, shown) : h('input', { ...common, type: 'text', value: shown })
    const status = statusOf({ kind: 'text', code, control }, this.#config, catalog)
    return h('div', { class: 'question', part: 'question', 'data-status': status },
      h('label', { class: 'field', for: id }, h('span', {}, q.name, q.required ? '' : ` (${t.optional})`), field),
      h('div', { id: `${id}-msg` }, q.help ? h('p', { class: 'hint' }, q.help) : null, h('p', { class: 'hint' }, fill(t.textCount, { n: [...shown].length, max: q.maxLength })), problem ? h('p', { class: 'error', role: 'alert' }, problem) : null))
  }

  // ---- price, pictures, review ---------------------------------------------------------------------------------------------------

  #aside(steps: Step[], index: number): Node {
    const t = this.#t
    const cfg = this.#config
    const catalog = this.#catalog as Catalog
    const price = cfg?.price
    const money = (m: { amountMinor: bigint; currency: string; fractionDigits: number }) => formatMoney(m.amountMinor, m.currency, this.#lang, { decimals: m.fractionDigits })
    const doc = catalog.document
    const context = this.#session ? h('div', { class: 'row' },
      doc.currencies.length > 1 ? h('label', { class: 'field' }, t.currency, h('select', { 'data-focus': 'ctx-cur', onchange: (e) => this.#setContext(undefined, (e.target as HTMLSelectElement).value) }, ...doc.currencies.map((c) => h('option', { value: c.code, ...(c.code === this.#session?.options.currency ? { selected: true } : {}) }, c.code)))) : null,
      doc.regions.length > 1 ? h('label', { class: 'field' }, t.region, h('select', { 'data-focus': 'ctx-reg', onchange: (e) => this.#setContext((e.target as HTMLSelectElement).value, undefined) }, ...doc.regions.map((r) => h('option', { value: r.code, ...(r.code === this.#session?.options.region ? { selected: true } : {}) }, r.code)))) : null) : null
    const visualPanel = this.#pictures ? h('figure', { class: 'picture panel', part: 'picture', 'data-view': this.#viewFor(steps, index) === null ? '' : String(this.#viewFor(steps, index)) }) : null
    const drawingPanel = this.#drawing ? h('figure', { class: 'drawing panel', part: 'drawing', 'aria-label': t.drawing }) : null
    const priceNodes: Child[] = price
      ? [h('div', { class: 'total', part: 'total' }, money(price.total)), price.lines.length > 1 ? h('ul', { class: 'lines' }, ...price.lines.map((l) => h('li', {}, h('span', {}, l.name), h('span', {}, money(l.amount))))) : null,
        ...price.recurring.map((r) => h('div', { class: 'hint' }, `${money(r.total)} / ${r.period}`))]
      : [h('p', { class: 'hint' }, cfg ? t.makeRemainingChoices : t.calculating)]
    return h('aside', { class: 'aside' }, visualPanel, drawingPanel, h('section', { class: 'panel', part: 'price', 'aria-live': 'polite', 'aria-label': t.price }, h('h3', {}, t.price), ...priceNodes, context))
  }

  #setContext(region: string | undefined, currency: string | undefined): void {
    const s = this.#session
    const catalog = this.#catalog
    if (!s || !catalog) return
    this.#contextOverride = { region: region ?? s.options.region, currency: currency ?? s.options.currency }
    void this.#startSession(catalog, null)
  }

  #viewFor(steps: Step[], index: number): number | null {
    const catalog = this.#catalog
    if (!catalog) return null
    const tabs = onScreenViews(catalog)
    if (!tabs.length) return null
    const want = this.#view_ ?? steps[index]?.defaultView ?? null
    return tabs.some((v) => v.idx === want) ? want : (tabs[0]?.idx ?? null)
  }

  #paintPictures(): void {
    const pictures = this.#pictures
    const catalog = this.#catalog
    const cfg = this.#config
    if (!pictures || !catalog || this.#phase !== 'ready') return
    const token = ++this.#paintToken
    const t = this.#t
    // option thumbnails
    for (const img of this.#root.querySelectorAll<HTMLImageElement>('img[data-sha]')) {
      const sha = img.getAttribute('data-sha') ?? ''
      const picture = catalog.document.options.find((o) => o.image?.sha256 === sha)?.image
      if (!picture) continue
      void pictures.option(picture).then((d) => { if (d.url && img.isConnected) { img.src = d.url; img.alt = d.alt; img.hidden = false } })
    }
    // the view of the step
    const figure = this.#root.querySelector<HTMLElement>('figure.picture')
    if (!figure || !cfg) return
    const steps = this.#steps()
    const index = this.#step === REVIEW ? steps.length : Math.max(0, steps.findIndex((s) => s.id === this.#step))
    const view = this.#viewFor(steps, index)
    const fill_ = (d: Drawn | null) => {
      const parts: Child[] = []
      const tabs = onScreenViews(catalog)
      if (d?.url) parts.push(h('img', { src: d.url, alt: d.alt, referrerpolicy: 'no-referrer' }))
      else if (d?.failed) parts.push(h('p', { class: 'hint' }, t.pictureFailed))
      if (tabs.length > 1) parts.push(h('div', { class: 'tabs', role: 'group', 'aria-label': t.views }, ...tabs.map((v) => h('button', { type: 'button', class: 'btn tab', part: 'button', 'aria-pressed': String(v.idx === view), 'data-focus': `view-${v.idx}`, onclick: () => { this.#view_ = v.idx; this.#figure = { key: '', drawn: null }; this.#render() } }, v.title))))
      figure.replaceChildren(...parts.filter((p): p is Node | string => Boolean(p)))
    }
    if (view === null) return
    const selected = settledSelections(catalog, cfg, (this.#session?.toRequest().selections ?? []) as [number, number][]).map(([, o]) => o)
    const key = JSON.stringify([view, selected])
    if (key === this.#figure.key) { fill_(this.#figure.drawn); return }
    fill_(this.#figure.drawn)
    void pictures.view(selected, view).then((d) => {
      if (token !== this.#paintToken || !figure.isConnected) return
      this.#figure = { key, drawn: d }
      fill_(d)
    })
  }

  /** The buyer's numbers and texts as the engine's facts take them (indexes, as for the evaluation). */
  #drawingInputs(catalog: Catalog): { numbers: [number, number][]; texts: [number, string][] } {
    const numbers: [number, number][] = []
    for (const n of catalog.document.numbers ?? []) {
      const v = this.#answers[n.code]
      if (typeof v === 'number') numbers.push([n.idx, v])
    }
    const texts: [number, string][] = []
    for (const x of catalog.document.texts ?? []) {
      const v = this.#answers[x.code]
      if (typeof v === 'string' && v !== '') texts.push([x.idx, v])
    }
    return { numbers, texts }
  }

  /** The parametric drawing: the engine draws, the element only shows its answer as an <img> from a blob: URL (rule 278). */
  #paintDrawing(): void {
    const drawing = this.#drawing
    const catalog = this.#catalog
    const cfg = this.#config
    if (!drawing || !catalog || this.#phase !== 'ready') return
    const figure = this.#root.querySelector<HTMLElement>('figure.drawing')
    if (!figure) return
    const t = this.#t
    const lang = this.#lang
    if (this.#drawViews === null) {
      this.#drawViews = []
      void drawing.views().then((views) => {
        if (this.#drawing !== drawing) return
        this.#drawViews = views
        this.#render()
      })
      return
    }
    const views = this.#drawViews
    const view = views === 'failed' ? '' : (views.some((v) => v.id === this.#drawView) ? this.#drawView : views[0]?.id) ?? ''
    const fill_ = (state: DrawingState | null, pending: string) => {
      const parts: (Node | string)[] = []
      if (views === 'failed' || state?.status === 'failed') parts.push(h('p', { class: 'hint', role: 'status' }, t.drawingFailed))
      else if (state?.status === 'ready') parts.push(h('img', { src: state.url, alt: state.alt, referrerpolicy: 'no-referrer' }))
      else if (state?.status === 'incomplete') parts.push(h('p', { class: 'hint', role: 'status' }, t.drawingIncomplete))
      else if (state?.status === 'invalid') parts.push(h('p', { class: 'hint', role: 'status' }, t.drawingInvalid))
      else if (state?.status === 'absent') parts.push(h('p', { class: 'hint', role: 'status' }, t.drawingAbsent))
      else parts.push(h('p', { class: 'hint', role: 'status' }, pending))
      if (views !== 'failed' && views.length > 1) {
        parts.push(h('div', { class: 'tabs', role: 'group', 'aria-label': t.views }, ...views.map((v) => h('button', { type: 'button', class: 'btn tab', part: 'button', 'aria-pressed': String(v.id === view), 'data-focus': `dview-${v.id}`, onclick: () => { this.#drawView = v.id; this.#render() } }, lang === 'uk' ? v.label_uk : v.label_en))))
      }
      figure.replaceChildren(...parts)
    }
    if (views === 'failed') { fill_(null, ''); return }
    // the engine is asked only about a settled, complete configuration (as the storefront does)
    if (!cfg || cfg.status !== 'valid' || !cfg.complete) { fill_(null, t.drawingPending); return }
    const inputs = this.#drawingInputs(catalog)
    const key = JSON.stringify([cfg.raw, inputs, lang, view])
    const token = ++this.#drawToken
    if (key === this.#drawn.key) { fill_(this.#drawn.state, t.drawingPending); return }
    fill_(null, t.drawingPending)
    void drawing.draw(cfg.raw, inputs.numbers, inputs.texts, lang, view, () => token !== this.#drawToken || this.#drawing !== drawing).then((state) => {
      if (token !== this.#drawToken || this.#drawing !== drawing || !figure.isConnected) return
      this.#drawn = { key, state }
      fill_(state, t.drawingPending)
    })
  }

  #reviewBody(steps: Step[]): Node {
    const t = this.#t
    const cfg = this.#config
    const catalog = this.#catalog as Catalog
    const out: Node[] = [h('p', { class: 'help' }, t.reviewHelp)]
    if (!cfg) return h('div', {}, ...out)
    if (cfg.status === 'invalid') {
      const c = cfg.conflicts[0]
      const names = c ? c.selections.map((s) => `${catalog.feature(s.feature)?.name ?? ''}: ${catalog.option(s.feature, s.option)?.name ?? ''}`).join('; ') : ''
      out.push(h('div', { class: 'banner', role: 'alert' }, names ? fill(t.conflictList, { names }) : t.conflictNone))
    }
    const rows: Node[] = []
    for (const f of cfg.featureList) {
      if (this.#hidden.has(f.code) || !f.selected.length) continue
      rows.push(h('dt', {}, f.name), h('dd', {}, f.optionList.filter((o) => f.selected.includes(o.code)).map((o) => o.name).join(', ')))
    }
    for (const n of Object.values(cfg.numbers)) if (n.value !== undefined && !this.#hidden.has(n.code) && !n.error) rows.push(h('dt', {}, n.name), h('dd', {}, `${n.formatted ?? ''}${n.unit ? ` ${n.unit}` : ''}`))
    for (const x of Object.values(cfg.texts)) if (x.value && !this.#hidden.has(x.code) && !x.error) rows.push(h('dt', {}, x.name), h('dd', {}, x.value))
    if (rows.length) out.push(h('dl', { class: 'summary' }, ...rows))
    const todo = steps.flatMap((s) => questionsOf(s).filter((q) => statusOf(q, cfg, catalog) === 'todo').map((q) => ({ step: s, q })))
    if (todo.length && cfg.status === 'valid') {
      out.push(h('div', { class: 'panel' }, h('h3', {}, t.missingTitle), h('ul', { class: 'lines' }, ...todo.map(({ step, q }) => h('li', {}, h('button', { type: 'button', class: 'btn', onclick: () => this.#go(step.id) }, fill(t.goTo, { name: (q.kind === 'feature' ? catalog.feature(q.code)?.name : q.kind === 'number' ? catalog.number(q.code)?.name : catalog.text(q.code)?.name) ?? '' })))))))
    }
    for (const n of cfg.notices) out.push(h('p', { class: 'notice' }, n.message))
    if (cfg.status === 'valid') out.push(this.#copyLink())
    out.push(this.#quoteSection(cfg))
    return h('div', { class: 'questions' }, ...out)
  }

  /** The address of this configuration: the page's own address with the link query string (no text answers, rule 95). */
  #copyLink(): Node {
    const t = this.#t
    const url = `${location.href.split(/[?#]/)[0]}?${this.#linkText()}`
    return h('div', { class: 'row' },
      h('button', { type: 'button', class: 'btn', part: 'button', 'data-focus': 'copy-link', onclick: async () => {
        try { await navigator.clipboard.writeText(url); this.#copied = 1 } catch { this.#copied = 2 }
        this.#render()
      }, 'aria-live': 'polite' }, this.#copied === 1 ? t.linkCopied : t.copyLink),
      this.#copied === 2 ? h('input', { type: 'text', readonly: true, 'aria-label': t.copyLink, 'data-focus': 'link-text', value: url, onfocus: (e) => (e.target as HTMLInputElement).select() }) : null)
  }

  #quoteUrl(): string | null {
    return this.quotes || siblingUrl(this.api, 'quotes')
  }

  #quoteSection(cfg: Configuration): Node {
    const quote = this.#quoteForm(cfg)
    return this.#bm ? h('div', { class: 'questions' }, this.#bm.panel(), quote) : quote
  }

  #quoteForm(cfg: Configuration): Node {
    const t = this.#t
    const bm = this.#bm
    const url = this.#quoteUrl()
    if (!url || !this.key) return h('div')
    const q = this.#quote
    if (q.sent) {
      return h('div', { class: 'ok', role: 'status' }, h('h3', {}, t.sentTitle), h('p', {}, fill(t.sentBody, { id: q.sent })),
        h('button', { type: 'button', class: 'btn', onclick: () => { this.#quote = freshQuote(); this.#render() } }, t.newRequest))
    }
    if (bm ? bm.size === 0 : !cfg.complete || !cfg.canFinalize) return bm ? h('div') : h('p', { class: 'hint' }, t.quoteIncomplete)
    if (!q.open) return h('button', { type: 'button', class: 'btn primary', part: 'button primary', 'data-focus': 'quote-open', onclick: () => { this.#quote.open = true; this.#render() } }, t.requestQuote)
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
      bm ? null : field('quantity', t.quantity, 'text', Boolean(problems.quantity), t.quantityProblem),
      field('comment', t.yourComment, 'text', false, ''),
      q.error ? h('p', { class: 'error', role: 'alert' }, q.error) : null,
      h('div', { class: 'nav' },
        h('button', { type: 'button', class: 'btn', onclick: () => { this.#quote.open = false; this.#render() } }, t.cancel),
        h('button', { type: 'submit', class: 'btn primary', part: 'button primary', disabled: q.sending }, q.sending ? t.sending : t.send)))
  }

  async #submit(cfg: Configuration): Promise<void> {
    const catalog = this.#catalog
    const session = this.#session
    const url = this.#quoteUrl()
    if (!catalog || !session || !url || this.#quote.sending) return
    this.#quote.touched = true
    const { problems, quantity } = checkBuyer(this.#buyer)
    if (Object.keys(problems).length) { this.#render(); return }
    this.#quote.sending = true
    this.#quote.error = null
    this.#render()
    const bm = this.#bm
    const body = bm ? bm.body(this.catalog, this.#buyer) : quoteBody(this.catalog, catalog, session, cfg, this.#buyer, quantity)
    if (!body) { this.#quote.sending = false; this.#render(); return }
    const result = await sendQuoteRequest(body, { quoteApiUrl: url, apiKey: this.key, lang: this.#lang, fetch: this.#fetchFn })
    this.#quote.sending = false
    if (result.ok) {
      this.#quote = freshQuote(result.id)
      this.#buyer = { name: '', phone: '', email: '', comment: '', quantity: '1' }
      bm?.clear()
      this.#emit<OsnovaQuoteRequestedDetail>('osnova-quote-requested', { id: result.id })
    } else {
      this.#quote.error = (bm?.refusal(result.position) ?? '') + result.message
      this.#emit<OsnovaErrorDetail>('osnova-error', { code: result.code, message: result.message, retryable: result.retryable, status: result.status, during: 'quote' })
    }
    this.#render()
  }
}
