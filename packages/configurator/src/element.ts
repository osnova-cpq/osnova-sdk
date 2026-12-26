// <osnova-configurator>: the whole buyer flow (steps, questions, reasons, price, pictures, quote request) in one custom element
// built on @osnova-cpq/client. It holds the buyer's inputs in memory only (no cookies, no storage, rule 280) and decides nothing:
// availability, reasons, defaults, completeness and every amount come from engine replies (rules 2, 56).
import { Catalog, createOsnova, type OsnovaClient, formatScaled, HttpError, InvalidAnswerError, OsnovaError, errorInfo, type AnswerValue, type Configuration, type HydratedAlternative, type HydratedOption, type HydratedReason, type Session } from '@osnova-cpq/client'
import { deviceToday, daysFromIso, hmFromMinutes, isoFromDays, minutesFromHm } from '@osnova-cpq/client/dates'
import { formatMoney, formatNumber, parseDecimal } from '@osnova-cpq/client/format'
import { linkFromConfiguration, parseLink, toLink, type LinkNoticeCode, type LinkState } from '@osnova-cpq/client/link'
import type { ResolvePatchEntry } from '@osnova-cpq/client/resolve'
import { h, redraw, type Child } from './dom'
import type { OsnovaChangeDetail, OsnovaCompleteDetail, OsnovaErrorDetail, OsnovaExchangeDetail } from './events'
import { buildSteps, probeFor, questionsOf, statusOf, stepStatus, type Question, type Step } from './model'
import { settledSelections } from './settled'
import { collectIssues, constraintLabel, isBlocking, issueLabel, issuesByQuestion, issueTone, questionNameByCode, summaryTitle, type Issue } from './issues'
import type { BasketHost, BasketUi } from './basket'
import type { PriceDetailsHost, PriceDetailsUi } from './price-details'
import type { QuoteFormHost, QuoteFormUi } from './quote-form'
import type { UnblockHost, UnblockUi } from './unblock'
import { applyStyles } from './sheet'
import { CSS } from './styles'
import { errorSentence, fill, finishedText, limitsText, linkNoticeText, textLimitText, recurringLabel, strings, type Lang, type Strings } from './strings'
import { hasDrawing, type DrawingLoader } from './drawing'
import type { MediaHost, MediaUi } from './media'
import { hasPictures, onScreenViews, type ResolverLoader } from './visuals'

const REVIEW = 'review'
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** A sentence made when it is drawn, so it follows the language. */
type Say = () => string
const NUMBER_DEBOUNCE_MS = 750
const TEXT_DEBOUNCE_MS = 600
/** From this width of the element (not of the window) the price and the pictures stand beside the questions. */
const WIDE_PX = 720
const ATTRIBUTES = ['catalog', 'key', 'api', 'assets', 'quotes', 'locale', 'currency', 'region', 'link', 'quantity', 'basket'] as const

/** The hosted service answers with the catalogs' pictures on a domain of their own, so an uploaded file never shares a site with it. */
const HOSTED_API_HOST = 'api.osnovacpq.com'
const HOSTED_ASSETS = 'https://assets.osnovacpqusercontent.com'

/** The address of a sibling service: `https://api.example.com` → `https://quotes.example.com`, and the hosted service's own picture
 *  address. Null when the host has no `api.` label. */
export function siblingUrl(api: string, label: 'quotes' | 'assets'): string | null {
  try {
    const u = new URL(api)
    if (label === 'assets' && u.hostname === HOSTED_API_HOST) return HOSTED_ASSETS
    if (!u.hostname.startsWith('api.')) return null
    u.hostname = `${label}.${u.hostname.slice(4)}`
    return u.origin
  } catch {
    return null
  }
}

/** The properties that have a setter: what a page may set on the element before it is defined. */
const UPGRADABLE = ['catalog', 'key', 'api', 'assets', 'quotes', 'locale', 'currency', 'region', 'link', 'basket']

declare const __OSNOVA_BUNDLE__: boolean | undefined
/** The classic-script build and the ESM build both put their sibling files (`media.js`, `visuals.js`, `drawing.js`, `basket.js`, `unblock.js`, `price-details.js`) next to the script that loaded them. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sibling = async (file: string): Promise<any> => {
  if (!scriptBase) throw new Error(`no base address for ${file}`)
  return import(/* @vite-ignore */ new URL(`./${file}`, scriptBase).href)
}
function defaultResolverLoader(): ResolverLoader {
  return async () => (typeof __OSNOVA_BUNDLE__ !== 'undefined' && __OSNOVA_BUNDLE__ ? await sibling('visuals.js') : await import('./visuals-entry')).load()
}
/** The drawing engine is `drawing.js` (with its Wasm) beside the script, fetched only for a catalog with `product_drawing`. */
export function defaultDrawingLoader(): DrawingLoader {
  return async () => (typeof __OSNOVA_BUNDLE__ !== 'undefined' && __OSNOVA_BUNDLE__ ? await sibling('drawing.js') : await import('./drawing-entry')).load()
}
/** The basket is `basket.js` beside the script, fetched only by a page that sets `basket`. */
export type BasketLoader = () => Promise<{ create: (host: BasketHost) => BasketUi }>
const defaultBasketLoader = (): BasketLoader => () => (typeof __OSNOVA_BUNDLE__ !== 'undefined' && __OSNOVA_BUNDLE__ ? sibling('basket.js') : import('./basket-entry'))
/** The panel of pictures and drawings is `media.js` beside the script, fetched only for a catalog that has any. */
export type MediaLoader = () => Promise<{ create: (host: MediaHost) => MediaUi }>
const defaultMediaLoader = (): MediaLoader => () => (typeof __OSNOVA_BUNDLE__ !== 'undefined' && __OSNOVA_BUNDLE__ ? sibling('media.js') : import('./media-entry'))
/** The blocked-option resolver is `unblock.js` beside the script, fetched only when a buyer clicks "How to choose this?". */
export type UnblockLoader = () => Promise<{ create: (host: UnblockHost) => UnblockUi }>
const defaultUnblockLoader = (): UnblockLoader => () => (typeof __OSNOVA_BUNDLE__ !== 'undefined' && __OSNOVA_BUNDLE__ ? sibling('unblock.js') : import('./unblock-entry'))
/** Order charges and price breakdown live in `price-details.js`, loaded for catalogs with `order_prices` or when breakdown opens. */
export type PriceDetailsLoader = () => Promise<{ create: (host: PriceDetailsHost) => PriceDetailsUi }>
const defaultPriceDetailsLoader = (): PriceDetailsLoader => () => (typeof __OSNOVA_BUNDLE__ !== 'undefined' && __OSNOVA_BUNDLE__ ? sibling('price-details.js') : import('./price-details-entry'))
/** The quote request form is `quote.js` beside the script, loaded when the buyer requests a quote or opens Review. */
export type QuoteLoader = () => Promise<{ create: (host: QuoteFormHost) => QuoteFormUi }>
const defaultQuoteLoader = (): QuoteLoader => () => (typeof __OSNOVA_BUNDLE__ !== 'undefined' && __OSNOVA_BUNDLE__ ? sibling('quote.js') : import('./quote-entry'))
let scriptBase = ''
/** Set once by the entry module: the address of the file this code was loaded from. */
export function setScriptBase(url: string): void {
  scriptBase = url
}

export class OsnovaConfiguratorElement extends HTMLElement {
  static observedAttributes = ATTRIBUTES

  /** For tests and special hosts: the `fetch` the element uses (default: the page's). */
  // `declare`: no field is made, so a `fetch` the page set before the element was defined stays
  declare fetch: typeof fetch | undefined
  /** For tests and special hosts: how the picture resolver is loaded (default: `visuals.js` beside the script). */
  resolverLoader: ResolverLoader | undefined
  /** For tests and special hosts: how the drawing engine is loaded (default: `drawing.js` beside the script). */
  drawingLoader: DrawingLoader | undefined
  /** For tests and special hosts: how the basket file is loaded (default: `basket.js` beside the script). */
  basketLoader: BasketLoader | undefined
  /** For tests and special hosts: how the picture and drawing panel is loaded (default: `media.js` beside the script). */
  mediaLoader: MediaLoader | undefined
  /** For tests and special hosts: how the blocked-option resolver is loaded (default: `unblock.js` beside the script). */
  unblockLoader: UnblockLoader | undefined
  /** For tests and special hosts: how order charges and price breakdown are loaded (default: `price-details.js` beside the script). */
  priceDetailsLoader: PriceDetailsLoader | undefined
  /** For tests and special hosts: how the quote request form is loaded (default: `quote.js` beside the script). */
  quoteLoader: QuoteLoader | undefined

  readonly #root: ShadowRoot
  readonly #view: HTMLElement
  #connected = false
  #run = 0
  #phase: 'idle' | 'loading' | 'ready' | 'failed' = 'idle'
  #failure: Say | null = null
  #catalog: Catalog | null = null
  #session: Session | null = null
  #media: MediaUi | 'loading' | 'failed' | null = null
  #wide = true
  #sizes: ResizeObserver | null = null
  #config: Configuration | null = null
  #hidden = new Set<string>()
  #step: string | null = null
  #wasComplete = false
  #lastLink = ''
  /** Questions left without an answer on purpose; the engine fills the defaults of every other one (`fill_defaults`, feature 044). */
  #leftEmpty: string[] = []
  #answers: Record<string, AnswerValue> = {}
  #finished = new Set<string>()
  #pending = new Map<string, string | string[]>()
  #drafts = new Map<string, string>()
  #dirtyDrafts = new Set<string>()
  #problems = new Map<string, Say>()
  /** The configuration is older than the buyer's last change: its answer is on its way, or it failed. */
  #stale = false
  #contextOverride: { region?: string; currency?: string } = {}
  #resolveAfter: number | null = null
  #bm: BasketUi | null = null
  #bmLoading = false
  #copied: 0 | 1 | 2 = 0
  #unblockUi: UnblockUi | null = null
  #unblockLoading = false
  #unblockFailedKey: string | null = null
  #pd: PriceDetailsUi | null = null
  #pdLoading = false
  #qf: QuoteFormUi | null = null
  #qfLoading = false
  #qfOpenWanted = false
  #breakdownOpen = false
  #traceOpen = false
  #warnedStep: string | null = null
  #focusQuestion: string | null = null
  #coveredProbes = new Set<string>()
  #alts: Record<string, HydratedAlternative> = {}
  #osnova: OsnovaClient | null = null
  #currentVersion: string | null = null
  #linkNotices: LinkNoticeCode[] = []
  #pinnedGone = false
  #droppedChoices = false
  #pricesMayHaveChanged = false
  #switchFailed = false
  #switching = false
  #stepperOpen = false
  /** The other options of the step just opened are being asked for: none is called unavailable before the answer. */
  #probing = false
  #keepAlts = false
  #stepSeen: string | null | undefined
  /** The last valid reply: an invalid one says nothing about the answers, and what the buyer sees must not vanish with it. */
  #valid: Configuration | null = null
  /** The view is being replaced: a browser sends `blur` to a field it takes off the page, and the buyer has not left it. */
  #drawing = false
  #qfFailed = false
  #lastExchange: OsnovaExchangeDetail | null = null
  readonly #onVvChange = () => this.#syncViewport()

  constructor() {
    super()
    this.#root = this.attachShadow({ mode: 'open', delegatesFocus: true })
    this.#root.addEventListener('mousedown', (e) => {
      const t = e.target
      if (!(t instanceof Element) || !t.closest('button,summary')) return
      const cur = this.#root.activeElement ?? (document.activeElement !== this ? document.activeElement : null)
      if (cur instanceof HTMLElement && cur.matches('input,textarea,select')) cur.blur()
      e.preventDefault()
    }, true)
    applyStyles(this.#root, CSS)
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
  /** The most recent `/v1/evaluate` exchange (body, reply or error code, requestId, durationMs; never the key). */
  get lastExchange(): OsnovaExchangeDetail | null { return this.#lastExchange }
  /** The id of the currently open step (or `'review'`), or null before ready. */
  get currentStep(): string | null { return this.#phase === 'ready' ? (this.#step ?? this.#steps()[0]?.id ?? REVIEW) : null }

  /** Navigate to a step by id (or `'review'`). Returns true when the step exists. */
  goToStep(stepId: string): boolean {
    if (this.#phase !== 'ready' || !this.#catalog) return false
    if (stepId !== REVIEW && !this.#steps().some((s) => s.id === stepId)) return false
    this.#go(stepId)
    return true
  }

  /** Navigate to the step containing question `code` and focus it. Returns true when reachable. */
  goToQuestion(code: string): boolean {
    if (this.#phase !== 'ready' || !this.#catalog) return false
    if (!this.#steps().some((s) => questionsOf(s).some((q) => q.code === code))) return false
    this.#goToQuestion(code)
    return true
  }

  /** Apply a link query string without restarting when catalog and version match (for Back/Forward and language switches). */
  applyLink(link: string): void {
    const clean = link.replace(/^\?/, '')
    if (this.#phase !== 'ready' || !this.#catalog) return this.#restartWith(clean)
    if (clean === this.#lastLink) return
    const parsed = parseLink(clean)
    if (parsed.state.version && parsed.state.version !== this.#catalog.version) return this.#restartWith(clean)
    this.#linkNotices = parsed.notices
    const catalog = this.#catalog
    const nextStep = parsed.state.step ?? this.#steps()[0]?.id ?? REVIEW
    const curReq = this.#session ? parseLink(this.#lastLink).state : null
    const sameNonStep = curReq !== null
      && JSON.stringify(curReq.selections) === JSON.stringify(parsed.state.selections)
      && JSON.stringify(curReq.finished) === JSON.stringify(parsed.state.finished)
      && JSON.stringify(curReq.numbers) === JSON.stringify(parsed.state.numbers)
      && (curReq.currency ?? null) === (parsed.state.currency ?? null)
      && (curReq.region ?? null) === (parsed.state.region ?? null)
      && curReq.defaults === parsed.state.defaults
    if (sameNonStep) {
      if (this.currentStep !== nextStep) this.#go(nextStep)
      else this.#render()
      return
    }
    // Preserve in-memory free-text answers (Rule 95: texts never enter links)
    const keptTexts: Record<string, AnswerValue> = {}
    const keptDrafts = new Map<string, string>()
    for (const [k, v] of Object.entries(this.#answers)) {
      if (catalog.text(k)) keptTexts[k] = v
    }
    for (const [k, v] of this.#drafts) {
      if (catalog.text(k)) keptDrafts.set(k, v)
    }
    this.#answers = keptTexts
    this.#finished.clear()
    this.#drafts = keptDrafts
    this.#dirtyDrafts.clear()
    this.#problems.clear()
    this.#pending.clear()
    this.#leftEmpty = []
    this.#droppedChoices = false
    this.#contextOverride = {
      ...(parsed.state.region && catalog.document.regions.some((r) => r.code === parsed.state.region) ? { region: parsed.state.region } : {}),
      ...(parsed.state.currency && catalog.document.currencies.some((c) => c.code === parsed.state.currency) ? { currency: parsed.state.currency } : {}),
    }
    this.#step = nextStep
    void this.#startSession(catalog, parsed.state)
  }

  /** A link only a new start can follow (another version of the catalog, or an element that is not ready). */
  #restartWith(link: string): void {
    if (this.link !== link) this.setAttribute('link', link)
    if (this.#connected) this.#queueStart()
  }

  /** A new start a moment later, so several attributes set together start once. */
  #queueStart(): void {
    if (this.#resolveAfter === null) this.#resolveAfter = window.setTimeout(() => { this.#resolveAfter = null; if (this.#connected) void this.#start() }, 0)
  }

  /** Re-evaluate the current answers through the current `fetch` transport (e.g., after dealer sign-in/out). Keeps answers, step, media and basket. */
  refresh(): void {
    if (this.#phase !== 'ready' || !this.#catalog) return
    const old = this.#catalog
    const osnova = createOsnova({
      baseUrl: this.api,
      assetUrl: this.assets || siblingUrl(this.api, 'assets') || this.api,
      ...(this.key ? { apiKey: this.key } : {}),
      fetch: this.#fetchFn,
    })
    this.#osnova = osnova
    const next = new Catalog(old.document, old.version, old.assetBaseUrl, old.id, osnova.transport)
    this.#catalog = next
    // clear the previous session's prices and exchange immediately so another person's figures never stay on screen
    if (this.#config) this.#config = { ...this.#config, price: null }
    if (this.#valid) this.#valid = { ...this.#valid, price: null }
    this.#lastExchange = null
    // what holds the old transport, or is still loading for the old catalog, is made again
    this.#dropPriceDetails()
    if (this.#media === 'loading') this.#media = null
    this.#bm?.refresh()
    void this.#startSession(next, null)
  }

  /** Forget every answer and start again with the catalog's defaults. */
  reset(): void {
    this.#answers = {}
    this.#leftEmpty = []
    this.#finished.clear()
    this.#drafts.clear()
    this.#dirtyDrafts.clear()
    this.#problems.clear()
    this.#pending.clear()
    this.#qf?.reset()
    this.#qfOpenWanted = false
    this.#unblockUi?.clear()
    this.#unblockFailedKey = null
    this.#warnedStep = null
    this.#focusQuestion = null
    this.#coveredProbes.clear()
    this.#alts = {}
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
    if (typeof ResizeObserver !== 'undefined') {
      this.#sizes = new ResizeObserver(() => this.#measure())
      this.#sizes.observe(this.#view)
    }
    const vv = window.visualViewport
    if (vv) {
      vv.addEventListener('resize', this.#onVvChange)
      vv.addEventListener('scroll', this.#onVvChange)
    }
    this.#syncViewport()
    this.#measure()
    if (this.#phase === 'idle') void this.#start()
  }

  disconnectedCallback(): void {
    this.#connected = false
    if (this.#resolveAfter !== null) { clearTimeout(this.#resolveAfter); this.#resolveAfter = null }
    this.#sizes?.disconnect()
    const vv = window.visualViewport
    if (vv) {
      vv.removeEventListener('resize', this.#onVvChange)
      vv.removeEventListener('scroll', this.#onVvChange)
    }
    this.#run++
    this.#dispose()
    this.#phase = 'idle'
  }

  #syncViewport(): void {
    const vv = window.visualViewport
    if (!vv) {
      this.#view.removeAttribute('data-kbd-open')
      this.#view.style.removeProperty('--_vv-top')
      return
    }
    const open = window.innerHeight - vv.height > 120
    if (open) {
      this.#view.setAttribute('data-kbd-open', '')
      const top = Math.max(0, Math.round(vv.offsetTop))
      if (top > 0) this.#view.style.setProperty('--_vv-top', `${top}px`)
      else this.#view.style.removeProperty('--_vv-top')
    } else {
      this.#view.removeAttribute('data-kbd-open')
      this.#view.style.removeProperty('--_vv-top')
    }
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
        if (this.hasAttribute('basket')) this.#loadBasket()
        else { this.#bm?.dispose(); this.#bm = null; this.#render() }
      }
      return
    }
    if (name === 'link' && this.#catalog && this.#phase === 'ready') {
      this.applyLink(value ?? '')
      return
    }
    // another catalog, key, address or starting link
    this.#queueStart()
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
    const el = this
    return async (input, init) => {
      const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      let isEval = false
      try {
        const p = new URL(urlStr, 'https://invalid.local').pathname
        isEval = (init?.method ?? 'GET').toUpperCase() === 'POST' && (p.endsWith('/v1/evaluate') || p.endsWith('/v1/dealer/evaluate'))
      } catch { /* ignore */ }
      if (!isEval) return base(input, { ...init, credentials: 'omit', referrerPolicy: 'no-referrer' })
      let request: Record<string, unknown> = {}
      if (typeof init?.body === 'string') {
        try { request = JSON.parse(init.body) as Record<string, unknown> } catch { request = {} }
      }
      const started = typeof performance !== 'undefined' ? performance.now() : Date.now()
      const elapsed = () => Math.max(0, Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - started))
      try {
        const res = await base(input, { ...init, credentials: 'omit', referrerPolicy: 'no-referrer' })
        const requestId = res.headers.get('x-request-id')
        let parsed: unknown = null
        try { parsed = await res.clone().json() } catch { parsed = null }
        const errCode = !res.ok && parsed && typeof parsed === 'object' && typeof (parsed as { error?: unknown }).error === 'string'
          ? (parsed as { error: string }).error
          : (!res.ok ? 'HTTP_ERROR' : null)
        const detail: OsnovaExchangeDetail = { request, reply: res.ok ? parsed : null, status: res.status, error: errCode, requestId, durationMs: elapsed() }
        el.#lastExchange = detail
        el.#emit('osnova-exchange', detail)
        return res
      } catch (e) {
        if ((e as { name?: string })?.name !== 'AbortError') {
          const detail: OsnovaExchangeDetail = { request, reply: null, status: 0, error: 'NETWORK', requestId: null, durationMs: elapsed() }
          el.#lastExchange = detail
          el.#emit('osnova-exchange', detail)
        }
        throw e
      }
    }
  }

  #dispose(): void {
    this.#session?.destroy()
    this.#session = null
    if (typeof this.#media === 'object') this.#media?.dispose()
    this.#media = null
    this.#bm?.dispose()
    this.#bm = null
    this.#bmLoading = false
    this.#unblockUi?.clear()
    this.#unblockUi = null
    this.#unblockLoading = false
    this.#unblockFailedKey = null
    this.#pd?.dispose()
    this.#pd = null
    this.#pdLoading = false
    this.#qf = null
    this.#qfLoading = false
    this.#qfOpenWanted = false
    this.#qfFailed = false
    this.#config = this.#valid = null
  }

  #emit<T>(name: string, detail: T): void {
    this.dispatchEvent(new CustomEvent<T>(name, { detail, bubbles: true, composed: true }))
  }

  /** Says a caught failure to the buyer and to the page; returns its public code. */
  #fail(e: unknown, during: OsnovaErrorDetail['during'], show = true): string {
    const code = e instanceof OsnovaError ? e.code : 'INTERNAL'
    const { status = 0, requestId } = e as Partial<HttpError>
    if (show) {
      this.#phase = 'failed'
      this.#failure = () => errorSentence(code, this.#lang)
      this.#render()
    }
    this.#emit<OsnovaErrorDetail>('osnova-error', { code, message: errorSentence(code, this.#lang), retryable: errorInfo(code).retryable, status, ...(requestId ? { requestId } : {}), during })
    return code
  }

  #setupProblem(key: 'missingCatalog' | 'missingApi' | 'keyNotPublishable', code: string): void {
    this.#phase = 'failed'
    this.#failure = () => this.#t[key]
    this.#render()
    this.#emit<OsnovaErrorDetail>('osnova-error', { code, message: this.#t[key], retryable: false, status: 0, during: 'setup' })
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
    this.#leftEmpty = []
    this.#contextOverride = {}
    this.#qf = null
    this.#qfLoading = false
    this.#qfOpenWanted = false
    this.#unblockUi?.clear()
    this.#unblockFailedKey = null
    this.#breakdownOpen = false
    this.#traceOpen = false
    this.#warnedStep = null
    this.#focusQuestion = null
    this.#coveredProbes.clear()
    this.#alts = {}
    this.#osnova = null
    this.#currentVersion = null
    this.#linkNotices = []
    this.#pinnedGone = false
    this.#droppedChoices = false
    this.#pricesMayHaveChanged = false
    this.#switchFailed = false
    this.#switching = false
    this.#lastExchange = null
    if (!this.catalog) return this.#setupProblem('missingCatalog', 'CATALOG_REQUIRED')
    if (!this.api) return this.#setupProblem('missingApi', 'API_REQUIRED')
    // a secret or authoring key must never reach a browser: refuse it before any request
    if (this.key && !/^osn_pk_[A-Za-z0-9_-]+$/.test(this.key)) return this.#setupProblem('keyNotPublishable', 'KEY_KIND_NOT_ALLOWED')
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
      this.#osnova = osnova
      const link = this.link ? parseLink(this.link.replace(/^\?/, '')) : null
      this.#linkNotices = link?.notices ?? []
      let catalog: Catalog | null = null
      if (link?.state.version) {
        const ptrPromise = UUID_RE.test(this.catalog)
          ? osnova.transport.get<{ version: string }>(`/v1/catalog/current/${this.catalog}`).catch(() => null)
          : Promise.resolve(null)
        catalog = await osnova.catalog(link.state.version).catch((e) => {
          // only a version that is refused gives way to the newest one; a failure would drop the link's choices for nothing
          if (e instanceof HttpError && e.status < 500 && e.status !== 429) {
            this.#pinnedGone = true
            this.#pricesMayHaveChanged = true
            if (link.state.selections.length || link.state.finished.length || link.state.numbers.length) this.#droppedChoices = true
            return null
          }
          throw e
        })
        if (!catalog) {
          catalog = await osnova.catalog(this.catalog)
          this.#currentVersion = catalog.version
        } else {
          const ptr = await ptrPromise
          this.#currentVersion = ptr?.version ?? catalog.version
        }
      } else {
        catalog = await osnova.catalog(this.catalog)
        this.#currentVersion = catalog.version
      }
      if (run !== this.#run) return
      this.#catalog = catalog
      this.#step = link?.state.step ?? null
      // a link made for another version carries indexes of that version: its choices do not apply here
      const usable = link && (!link.state.version || link.state.version === catalog.version)
      await this.#startSession(catalog, usable ? link.state : link ? { ...link.state, selections: [], numbers: [], finished: [], version: null, defaults: false } : null)
    } catch (e) {
      if (run !== this.#run) return
      this.#fail(e, 'load')
    }
  }

  async #startSession(catalog: Catalog, link: LinkState | null): Promise<void> {
    const run = this.#run
    this.#session?.destroy()
    const doc = catalog.document
    const pick = (wanted: string | undefined, list: { code: string }[]) => (wanted && list.some((x) => x.code === wanted) ? wanted : list[0]?.code ?? '')
    const region = pick(this.#contextOverride.region ?? (this.region || link?.region || undefined), doc.regions)
    const currency = pick(this.#contextOverride.currency ?? (this.currency || link?.currency || undefined), doc.currencies)
    if (link && this.#answersFromLink(catalog, link)) this.#droppedChoices = true
    // `d=1`: the link already holds the defaults; a question it leaves without an answer stays so
    if (link?.defaults) this.#leftEmpty = doc.features.map((f) => f.code).filter((code) => this.#answers[code] === undefined)
    const hasDate = (doc.numbers ?? []).some((n) => n.display === 'date')
    const probes = this.#activeProbes(catalog, this.#step)
    this.#coveredProbes = new Set(probes)
    this.#alts = {}
    const session = catalog.session({
      region,
      currency,
      want: ['domains', 'price', 'why', 'price_detail', 'price_trace'],
      leftEmpty: this.#leftEmpty,
      ...(probes.length ? { alternativesFor: probes } : {}),
      quantity: 1,
      ...(hasDate ? { today: deviceToday() } : {}),
      initialAnswers: { ...this.#answers },
      initialFinished: [...this.#finished],
    })
    this.#session = session
    if (!this.#media && (hasPictures(catalog) || hasDrawing(catalog))) this.#loadMedia(catalog)
    if (this.hasAttribute('basket')) this.#loadBasket()
    if (this.#wantsPriceDetails(catalog)) this.#loadPriceDetails(catalog)
    this.#pd?.sync()
    this.#hidden = new Set(this.#conditional(catalog))
    session.subscribe((cfg) => {
      if (this.#session === session && run === this.#run) this.#onConfig(cfg)
    })
    this.#phase = 'ready'
    this.#stale = true
    this.#render()
    try {
      await session.evaluate()
    } catch (e) {
      this.#evaluateFailed(e, session)
    }
  }

  #loadMedia(catalog: Catalog): void {
    this.#media = 'loading'
    const run = this.#run
    ;(this.mediaLoader ?? defaultMediaLoader())().then((mod) => {
      if (run !== this.#run || this.#catalog !== catalog) return
      this.#media = mod.create(this.#mediaHost(catalog))
      this.#render()
    }).catch(() => {
      if (run !== this.#run) return
      this.#media = 'failed'
      this.#wasmFailed(hasPictures(catalog) ? 'visuals' : 'drawing', this.#t.mediaFailed)
      this.#render()
    })
  }

  #mediaHost(catalog: Catalog): MediaHost {
    const el = this
    return {
      el,
      root: el.#root,
      catalog,
      get lang() { return el.#lang },
      get fetchFn() { return el.#fetchFn },
      resolverLoader: el.resolverLoader ?? defaultResolverLoader(),
      drawingLoader: el.drawingLoader ?? defaultDrawingLoader(),
      config: () => el.#config,
      redraw,
      selected: () => (el.#config ? settledSelections(catalog, el.#config, (el.#session?.toRequest().selections ?? []) as [number, number][]).map(([, o]) => o) : []),
      answers: () => el.#answers,
      failed: (during, message) => el.#wasmFailed(during, message),
    }
  }

  #dropPriceDetails(): void {
    this.#pd?.dispose()
    this.#pd = null
    this.#pdLoading = false
  }

  #wantsPriceDetails(catalog: Catalog): boolean {
    return this.#breakdownOpen || (catalog.document.order_prices?.length ?? 0) > 0
  }

  #loadPriceDetails(catalog: Catalog): void {
    if (this.#pd || this.#pdLoading) return
    this.#pdLoading = true
    const run = this.#run
    ;(this.priceDetailsLoader ?? defaultPriceDetailsLoader())().then((mod) => {
      if (run !== this.#run || this.#catalog !== catalog) return
      this.#pdLoading = false
      this.#pd = mod.create(this.#priceDetailsHost(catalog))
      this.#pd.sync()
      this.#render()
    }, () => {
      if (run !== this.#run) return
      this.#pdLoading = false
      this.#render()
    })
  }

  #priceDetailsHost(catalog: Catalog): PriceDetailsHost {
    const el = this
    return {
      get catalog() { return catalog },
      get lang() { return el.#lang },
      session: () => el.#session,
      config: () => el.#config,
      stale: () => el.#stale,
      money: (m) => el.#money(m),
      vat: () => el.#vat(),
      render: () => el.#render(),
    }
  }

  #unblockHost(): UnblockHost {
    const el = this
    return {
      get catalog() { return el.#catalog as Catalog },
      get lang() { return el.#lang },
      session: () => el.#session,
      config: () => el.#config,
      answers: () => el.#answers,
      finished: () => [...el.#finished],
      leftEmpty: () => el.#leftEmpty,
      hidden: () => el.#hidden,
      vat: () => el.#vat(),
      apply: (patch) => el.#applyUnblock(patch),
      render: () => el.#render(),
    }
  }

  #loadQuote(openOnLoad = false): void {
    if (openOnLoad) this.#qfOpenWanted = true
    if (this.#qf) {
      if (openOnLoad) { this.#qf.open = true; this.#render() }
      return
    }
    // a file that could not be loaded is asked for again only when the buyer asks: every redraw would ask otherwise
    if (this.#qfLoading || (this.#qfFailed && !openOnLoad)) return
    this.#qfLoading = true
    this.#qfFailed = false
    const run = this.#run
    ;(this.quoteLoader ?? defaultQuoteLoader())().then((mod) => {
      if (run !== this.#run) return
      this.#qfLoading = false
      this.#qf = mod.create(this.#quoteHost())
      if (this.#qfOpenWanted) { this.#qf.open = true; this.#qfOpenWanted = false }
      this.#render()
    }, () => {
      if (run !== this.#run) return
      this.#qfLoading = false
      this.#qfOpenWanted = false
      this.#qfFailed = true
      this.#banner = () => errorSentence('NETWORK', this.#lang)
      this.#render()
    })
  }

  #quoteHost(): QuoteFormHost {
    const el = this
    return {
      get catalogId() { return el.catalog },
      get apiKey() { return el.key },
      get lang() { return el.#lang },
      get t() { return el.#t },
      get fetchFn() { return el.#fetchFn },
      errorSentence: (code) => errorSentence(code, el.#lang),
      quoteUrl: () => el.#quoteUrl(),
      session: () => el.#session,
      basket: () => el.#bm,
      stale: () => el.#stale,
      evaluateFailed: (e, s) => el.#evaluateFailed(e, s),
      emit: (name, detail) => el.#emit(name, detail),
      render: () => el.#render(),
    }
  }

  #loadBasket(): void {
    if (this.#bm || this.#bmLoading) return
    this.#bmLoading = true
    const run = this.#run
    ;(this.basketLoader ?? defaultBasketLoader())().then((mod) => {
      if (run !== this.#run) return
      this.#bmLoading = false
      this.#bm = mod.create(this.#basketHost())
      this.#render()
    }, () => {
      if (run !== this.#run) return
      this.#bmLoading = false
      this.#banner = () => errorSentence('NETWORK', this.#lang)
      this.#render()
    })
  }

  #basketHost(): BasketHost {
    const el = this
    return {
      get catalog() { return el.#catalog as Catalog },
      get lang() { return el.#lang },
      get t() { return el.#t },
      session: () => el.#session,
      config: () => (el.#stale ? null : el.#config),
      redraw,
      goToQuestion: (code) => el.#goToQuestion(code),
      firstBlocking: () => {
        if (!el.#catalog) return { count: 0, firstCode: null }
        const reachable = new Set(el.#steps().flatMap((s) => questionsOf(s).map((q) => q.code)))
        const blocking = collectIssues(el.#catalog, el.#config, el.#lang).filter(isBlocking)
        const keys = [...new Set(blocking.flatMap((i) => i.questions).filter((q) => reachable.has(q)))]
        return { count: Math.max(keys.length, blocking.length > 0 ? 1 : 0), firstCode: keys[0] ?? null }
      },
      vat: () => el.#vat(),
      cachedOrder: (req) => el.#pd?.cachedOrder(req) ?? null,
      restore: (answers, finished) => {
        el.#answers = { ...answers }
        el.#finished = new Set(finished)
        // a saved position holds the defaults already, as a `d=1` link does
        el.#leftEmpty = (el.#catalog as Catalog).document.features.map((f) => f.code).filter((code) => answers[code] === undefined)
        el.#drafts.clear()
        el.#problems.clear()
        el.#pending.clear()
        el.#unblockUi?.clear()
        el.#unblockFailedKey = null
        el.#step = el.#steps()[0]?.id ?? REVIEW
        void el.#startSession(el.#catalog as Catalog, null)
      },
      money: (m) => el.#money(m),
      render: () => el.#render(),
      el,
      fail: (e) => {
        const code = el.#fail(e, 'evaluate', false)
        el.#banner = () => errorSentence(code, el.#lang)
        el.#render()
      },
    }
  }

  #answersFromLink(catalog: Catalog, link: LinkState): boolean {
    let dropped = false
    const byFeature = new Map<string, string[]>()
    for (const [f, o] of link.selections) {
      const feature = catalog.featureByIdx(f)
      const option = catalog.optionByIdx(o)
      if (feature && option && catalog.featureForOptionIdx(o)?.idx === f) {
        byFeature.set(feature.code, [...(byFeature.get(feature.code) ?? []), option.code])
      } else {
        dropped = true
      }
    }
    for (const [code, options] of byFeature) this.#answers[code] = catalog.feature(code)?.kind === 'multi_choice' ? options : (options[0] as string)
    for (const [n, v] of link.numbers) {
      const q = catalog.numberByIdx(n)
      if (q) this.#answers[q.code] = v
      else dropped = true
    }
    for (const f of link.finished) {
      const feature = catalog.featureByIdx(f)
      if (feature && feature.kind === 'multi_choice') this.#finished.add(feature.code)
      else dropped = true
    }
    return dropped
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
    this.#probing = false
    if (this.#session !== session) return
    if ((e as { code?: string })?.code === 'ABORTED') return
    // the session did not take the answer: the configuration is behind only while another one is on its way
    if (e instanceof InvalidAnswerError) { this.#stale = session.inFlightCount > 0; return }
    this.#stale = true
    // a refused question stays beside its own field; anything else is shown above the questions and the last good price stays
    const code = this.#fail(e, 'evaluate', this.#config === null)
    if (this.#config !== null) { this.#banner = () => errorSentence(code, this.#lang); this.#render() }
  }
  #banner: Say | null = null

  /** The session moved to a newer version of the catalog: everything that holds indexes moves with it, by code. */
  #adopt(catalog: Catalog): void {
    this.#catalog = catalog
    for (const code of Object.keys(this.#answers)) {
      const f = catalog.feature(code)
      if (f) {
        const val = this.#answers[code]
        if (Array.isArray(val)) {
          const kept = val.filter((opt) => catalog.option(code, opt) !== undefined)
          if (kept.length) this.#answers[code] = kept
          else delete this.#answers[code]
        } else if (typeof val === 'string' && catalog.option(code, val) === undefined) {
          delete this.#answers[code]
        }
      } else if (!catalog.number(code) && !catalog.text(code)) {
        delete this.#answers[code]
      }
    }
    for (const code of [...this.#finished]) if (catalog.feature(code)?.kind !== 'multi_choice') this.#finished.delete(code)
    if (typeof this.#media === 'object') this.#media?.dispose()
    this.#media = null
    if (hasPictures(catalog) || hasDrawing(catalog)) this.#loadMedia(catalog)
    this.#dropPriceDetails()
    if (this.#wantsPriceDetails(catalog)) this.#loadPriceDetails(catalog)
    this.#bm?.refresh()
  }

  async #switchVersion(targetVersion: string): Promise<void> {
    if (this.#switching || !this.#osnova || !this.#session || !this.#catalog) return
    this.#switching = true
    this.#switchFailed = false
    const run = this.#run
    const session = this.#session
    try {
      const nextId = targetVersion === this.#currentVersion && UUID_RE.test(this.catalog) ? this.catalog : targetVersion
      const nextCatalog = await this.#osnova.catalog(nextId)
      if (run !== this.#run || this.#session !== session) return
      const report = session.rebase(nextCatalog)
      const doc = nextCatalog.document
      if (!doc.regions.some((r) => r.code === session.options.region)) session.options.region = doc.regions[0]?.code ?? ''
      if (!doc.currencies.some((c) => c.code === session.options.currency)) session.options.currency = doc.currencies[0]?.code ?? ''
      this.#adopt(nextCatalog)
      this.#currentVersion = nextCatalog.version
      this.#pinnedGone = false
      this.#pricesMayHaveChanged = true
      if (report.dropped.length > 0) this.#droppedChoices = true
      const probes = this.#activeProbes(nextCatalog, this.#step)
      session.options.alternativesFor = probes
      this.#coveredProbes = new Set(probes)
      this.#alts = {}
      this.#stale = true
      this.#render()
      await session.evaluate()
    } catch {
      if (run === this.#run) {
        this.#switchFailed = true
        this.#render()
      }
    } finally {
      this.#switching = false
    }
  }

  #linkBanners(): Node | null {
    const t = this.#t
    const catalog = this.#catalog
    const nodes: HTMLElement[] = []
    for (const code of this.#linkNotices) nodes.push(h('div', { class: 'banner', role: 'status' }, linkNoticeText(code, this.#lang)))
    if (this.#droppedChoices) nodes.push(h('div', { class: 'banner', role: 'status' }, t.linkChoicesDropped))
    if (this.#pricesMayHaveChanged) nodes.push(h('div', { class: 'banner', role: 'status' }, t.linkPricesChanged))
    if (this.#switchFailed) nodes.push(h('div', { class: 'banner banner-error', role: 'alert' }, t.linkSwitchFailed))
    if (this.#pinnedGone) nodes.push(h('div', { class: 'banner banner-warning', role: 'status' }, t.linkPinnedGone))
    if (catalog && this.#currentVersion && catalog.version !== this.#currentVersion) {
      const target = this.#currentVersion
      nodes.push(h('div', { class: 'banner banner-warning', role: 'status' },
        h('div', {}, h('strong', {}, t.linkNewerVersion)),
        h('button', { type: 'button', class: 'btn', part: 'button', 'data-focus': 'switch-version', onclick: () => void this.#switchVersion(target) }, t.linkSwitchNewest)))
    }
    const editingNode = this.#bm?.editingBanner()
    if (editingNode) nodes.push(editingNode as HTMLElement)
    return nodes.length ? h('div', { class: 'banners' }, ...nodes) : null
  }

  #onConfig(cfg: Configuration): void {
    if (!this.#catalog || !this.#session) return
    this.#config = cfg
    this.#banner = null
    this.#stale = this.#probing = false
    if (this.#session.catalog !== this.#catalog) this.#adopt(this.#session.catalog)
    if (cfg.status === 'valid') {
      this.#valid = cfg
      this.#alts = this.#keepAlts ? { ...this.#alts, ...cfg.alternatives } : { ...cfg.alternatives }
    }
    this.#keepAlts = false
    this.#pd?.sync()
    this.#bm?.syncCurrent()
    this.#copied = 0
    // the session delivers only the answer to the newest choices, so none of them is waiting any more
    this.#pending.clear()
    this.#dirtyDrafts.clear()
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
        total: total ? { currency: total.currency, minor: total.amountMinor.toString(), formatted: this.#money(total) } : null,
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

  #activeProbes(catalog: Catalog, step: string | null): string[] {
    // the open step's first, then the others' as far as one request takes them: opening the next step asks for nothing
    return [...new Set([step, ...this.#steps().map((s) => s.id)].flatMap((id) => probeFor(catalog, id)))].slice(0, 12)
  }

  #send(code: string, value: AnswerValue, debounceMs?: number): void {
    const session = this.#session
    if (!session) return
    this.#unblockUi?.clear()
    this.#unblockFailedKey = null
    this.#stale = true
    this.#keepAlts = false
    this.#alts = {}
    this.#pd?.sync()
    if (value === null || value === undefined) delete this.#answers[code]
    else this.#answers[code] = value
    if (this.#catalog) {
      const probes = this.#activeProbes(this.#catalog, this.#step)
      if (probes.length) session.options.alternativesFor = probes
      else delete session.options.alternativesFor
      this.#coveredProbes = new Set(probes)
    }
    session.answer({ [code]: value }, debounceMs ? { debounceMs } : undefined).catch((e) => this.#evaluateFailed(e, session))
  }

  async #resolveBlocked(featureCode: string, optionCode: string): Promise<void> {
    const key = `${featureCode}:${optionCode}`
    const run = this.#run
    this.#unblockFailedKey = null
    if (!this.#unblockUi) {
      if (this.#unblockLoading) return
      this.#unblockLoading = true
      try {
        const mod = await (this.unblockLoader ?? defaultUnblockLoader())()
        if (run !== this.#run) return
        this.#unblockUi = mod.create(this.#unblockHost())
      } catch {
        if (run !== this.#run) return
        this.#unblockFailedKey = key
        this.#render()
        return
      } finally {
        if (run === this.#run) this.#unblockLoading = false
      }
    }
    await this.#unblockUi.resolve(featureCode, optionCode)
  }

  #applyUnblock(patch: ResolvePatchEntry[]): void {
    const session = this.#session
    if (!session) return
    const batch: Record<string, AnswerValue> = {}
    for (const entry of patch) {
      const val: AnswerValue = entry.options !== undefined ? [...entry.options] : (entry.option ?? null)
      if (val === null) delete this.#answers[entry.question]
      else {
        this.#answers[entry.question] = val
        this.#pending.set(entry.question, val as string | string[])
      }
      batch[entry.question] = val
    }
    this.#stale = true
    this.#keepAlts = false
    this.#alts = {}
    this.#pd?.sync()
    if (this.#catalog) {
      const probes = this.#activeProbes(this.#catalog, this.#step)
      if (probes.length) session.options.alternativesFor = probes
      else delete session.options.alternativesFor
      this.#coveredProbes = new Set(probes)
    }
    this.#render()
    session.answer(batch).catch((e) => this.#evaluateFailed(e, session))
  }

  #choose(code: string, option: string): void {
    if (!this.#stale && !this.#pending.has(code) && this.#config?.status === 'valid' && !this.#config.missing.features.includes(code)) {
      const cur = this.#chosen(code)
      if (cur.length === 1 && cur[0] === option) return
    }
    this.#pending.set(code, option)
    this.#render()
    this.#send(code, option)
  }

  /** The options drawn as chosen: the buyer's, with the defaults the engine applied and what it fixed (rule 279's settled choices). */
  #chosen(code: string): string[] {
    const p = this.#pending.get(code)
    if (p !== undefined) return ([] as string[]).concat(p)
    const cfg = this.#config
    const catalog = this.#catalog
    const f = catalog?.feature(code)
    if (!cfg || !catalog || !f) return []
    const invalid = cfg.status === 'invalid'
    const own = invalid ? ([] as string[]).concat((this.#answers[code] as string | string[] | null | undefined) ?? []) : cfg.features[code]?.selected ?? []
    const valid = this.#valid
    // a question the engine still asks shows only what the buyer chose
    if (!valid || (invalid && own.length) || valid.missing.features.includes(code)) return own
    const settled = new Set(settledSelections(catalog, valid, []).map(([, o]) => o))
    return f.options.filter((o) => own.includes(o.code) || settled.has(o.idx)).map((o) => o.code)
  }

  #toggle(code: string, option: string): void {
    const list = this.#chosen(code)
    const next = list.includes(option) ? list.filter((o) => o !== option) : [...list, option]
    this.#pending.set(code, next)
    // a list the buyer emptied is not filled with its default again
    if (next.length === 0 && this.#session) this.#session.options.leftEmpty = this.#leftEmpty = [...this.#leftEmpty, code]
    this.#render()
    this.#send(code, next)
    if (next.length === 0) this.#finish(code, true)
  }

  #finish(code: string, on: boolean): void {
    const session = this.#session
    if (!session) return
    this.#stale = true
    this.#coveredProbes = new Set(session.options.alternativesFor ?? [])
    this.#alts = {}
    if (on) this.#finished.add(code)
    else this.#finished.delete(code)
    ;(on ? session.finish(code) : session.unfinish(code)).catch((e) => this.#evaluateFailed(e, session))
  }

  #numberInput(code: string, text: string, debounceMs = NUMBER_DEBOUNCE_MS, fromBlur = false): void {
    const catalog = this.#catalog
    const q = catalog?.number(code)
    if (!q) return
    if (fromBlur && (this.#drawing || !this.#dirtyDrafts.has(code))) return
    this.#drafts.set(code, text)
    if (text.trim() === '') {
      const had = this.#answers[code] !== undefined || this.#dirtyDrafts.has(code) || this.#problems.has(code) || Boolean(this.#config?.numbers[code]?.error)
      this.#problems.delete(code)
      this.#dirtyDrafts.delete(code)
      if (!had) return
      this.#send(code, null)
      return
    }
    let value: number | null = null
    if (q.display === 'date') value = daysFromIso(text)
    else if (q.display === 'time') value = minutesFromHm(text)
    else {
      const r = parseDecimal(text, q.scale, this.#lang)
      if (r.ok && r.scaled >= BigInt(Number.MIN_SAFE_INTEGER) && r.scaled <= BigInt(Number.MAX_SAFE_INTEGER)) value = Number(r.scaled)
    }
    if (value === null) {
      this.#problems.set(code, () => {
        const t = this.#t
        return q.display === 'date' ? t.dateReal : q.display === 'time' ? t.timeReal : q.scale === 0 ? t.numberDigits : fill(t.numberDigitsScale, { scale: q.scale })
      })
      this.#dirtyDrafts.delete(code)
      this.#render()
      return
    }
    const unchanged = !this.#dirtyDrafts.has(code) && !this.#stale && this.#config?.numbers[code]?.value === value && !this.#config?.numbers[code]?.error
    this.#problems.delete(code)
    if (unchanged) return
    if (debounceMs > 0) this.#dirtyDrafts.add(code)
    else this.#dirtyDrafts.delete(code)
    this.#send(code, value, debounceMs)
  }

  #textInput(code: string, text: string, debounceMs = TEXT_DEBOUNCE_MS, fromBlur = false): void {
    if (fromBlur && (this.#drawing || !this.#dirtyDrafts.has(code))) return
    this.#drafts.set(code, text)
    const val = text === '' ? null : text
    if (!this.#dirtyDrafts.has(code) && !this.#stale && (this.#config?.texts[code]?.value ?? null) === val && !this.#config?.texts[code]?.error) return
    if (debounceMs > 0) this.#dirtyDrafts.add(code)
    else this.#dirtyDrafts.delete(code)
    this.#send(code, val, debounceMs)
    this.#render()
  }

  #flushPending(): void {
    const catalog = this.#catalog
    if (!catalog) return
    for (const code of [...this.#dirtyDrafts]) {
      const text = this.#drafts.get(code)
      if (text === undefined) continue
      if (catalog.number(code)) {
        if (!this.#problems.has(code)) this.#numberInput(code, text, 0, true)
      } else if (catalog.text(code)) {
        this.#textInput(code, text, 0, true)
      }
    }
  }

  #go(step: string): void {
    this.#flushPending()
    this.#warnedStep = null
    this.#stepperOpen = false
    this.#step = step
    this.#probing = !!this.#catalog && step !== REVIEW && probeFor(this.#catalog, step).some((c) => !this.#coveredProbes.has(c))
    this.#render()
    if (this.#focusQuestion) {
      const code = this.#focusQuestion
      this.#focusQuestion = null
      const qEl = this.#root.querySelector<HTMLElement>(`[data-q="${code}"]`)
      if (qEl) { qEl.focus(); qEl.scrollIntoView?.({ block: 'center' }) }
    } else {
      this.#root.querySelector<HTMLElement>('[data-focus="top"]')?.focus()
    }
    if (this.#config) {
      const nextLink = this.#linkText()
      if (nextLink !== this.#lastLink) {
        this.#lastLink = nextLink
        this.#emit<OsnovaChangeDetail>('osnova-change', { configuration: this.#config, complete: this.#config.complete, link: nextLink })
      }
    }
    const session = this.#session
    if (this.#catalog && session && this.#probing) {
      const needed = this.#activeProbes(this.#catalog, step)
      for (const c of needed) this.#coveredProbes.add(c)
      this.#keepAlts = true
      session.options.alternativesFor = needed
      void session.evaluate().catch((e) => this.#evaluateFailed(e, session))
    }
  }

  #goToQuestion(code: string): void {
    const steps = this.#steps()
    const target = steps.find((s) => questionsOf(s).some((q) => q.code === code))
    if (!target) return
    if (this.#step === target.id || (this.#step === null && steps[0]?.id === target.id)) {
      const qEl = this.#root.querySelector<HTMLElement>(`[data-q="${code}"]`)
      if (qEl) { qEl.focus(); qEl.scrollIntoView?.({ block: 'center' }) }
      return
    }
    this.#focusQuestion = code
    this.#go(target.id)
  }

  #issueNodes(issues: Issue[], idPrefix: string): Node[] {
    return issues.map((i) =>
      h('p', {
        id: `${idPrefix}-${i.id}`,
        class: `msg-${issueTone(i.kind)}`,
        'data-issue-kind': i.kind,
        ...(i.kind === 'conflict' || i.kind === 'number' || i.kind === 'text' ? { role: 'alert' } : {}),
      }, h('span', { class: 'sr-only' }, issueLabel(i, this.#lang)), i.text),
    )
  }

  #issueSummary(issues: Issue[], reachable: Set<string>, heading: 'problems' | 'notes', asAlert = false): Node {
    const catalog = this.#catalog as Catalog
    const t = this.#t
    const title = heading === 'problems' ? summaryTitle(issues.length, this.#lang) : t.notesTitle
    return h('div', {
      class: 'error-summary',
      ...(asAlert ? { role: 'alert', tabindex: '-1', 'data-focus': 'error-summary' } : { role: 'status' }),
    },
      h('strong', {}, title),
      h('ul', {}, ...issues.map((i) =>
        h('li', { 'data-kind': i.kind },
          h('span', { class: `msg-${issueTone(i.kind)}` }, h('span', { class: 'sr-only' }, issueLabel(i, this.#lang)), i.text),
          i.questions.some((c) => reachable.has(c))
            ? h('span', { class: 'issue-links' }, ...i.questions.filter((c) => reachable.has(c)).map((c) =>
                h('button', { type: 'button', class: 'link-btn', onclick: () => this.#goToQuestion(c) }, fill(t.goTo, { name: questionNameByCode(catalog, c, this.#lang) })),
              ))
            : null,
        ),
      )),
    )
  }

  #statusPanel(allIssues: Issue[], reachable: Set<string>): { live: Node; panel: Node | null } {
    const catalog = this.#catalog as Catalog
    const t = this.#t
    const problems = allIssues.filter(isBlocking)
    const notes = allIssues.filter((i) => !isBlocking(i))
    const headline = problems.length ? summaryTitle(problems.length, this.#lang) : ''
    const live = h('p', { role: 'status', class: 'sr-only', 'data-testid': 'status-live' }, headline)
    if (!problems.length && !notes.length) return { live, panel: null }
    const renderItem = (i: Issue) => h('li', { 'data-kind': i.kind },
      h('span', { class: `msg-${issueTone(i.kind)}` }, h('span', { class: 'sr-only' }, issueLabel(i, this.#lang)), i.text),
      i.questions.some((c) => reachable.has(c))
        ? h('span', { class: 'issue-links' }, ...i.questions.filter((c) => reachable.has(c)).map((c) =>
            h('button', { type: 'button', class: 'link-btn', onclick: () => this.#goToQuestion(c) }, fill(t.goTo, { name: questionNameByCode(catalog, c, this.#lang) })),
          ))
        : null,
    )
    const panel = h('section', { class: 'panel status-panel', 'data-testid': 'status-panel', 'aria-label': problems.length ? t.needsAttention : t.notesTitle },
      h('h3', {}, problems.length ? t.needsAttention : t.notesTitle),
      problems.length ? h('p', { class: 'error' }, headline) : null,
      problems.length ? h('ul', {}, ...problems.map(renderItem)) : null,
      notes.length && problems.length ? h('h4', {}, t.notesTitle) : null,
      notes.length ? h('ul', {}, ...notes.map(renderItem)) : null,
    )
    return { live, panel }
  }

  // ---- rendering -----------------------------------------------------------------------------------------------------------------

  /** The width of the element decides the layout; an unmeasured one (0) counts as wide. */
  #measure(): void {
    const width = this.#view.clientWidth
    const wide = width === 0 || width >= WIDE_PX
    if (wide === this.#wide) return this.#syncStepper()
    this.#wide = wide
    this.#render()
  }

  #render(): void {
    const view = this.#view
    const active = this.#root.activeElement as (HTMLElement & { selectionStart?: number | null; selectionEnd?: number | null }) | null
    const focusKey = active?.getAttribute?.('data-focus') ?? null
    const caret = active && typeof active.selectionStart === 'number' ? [active.selectionStart, active.selectionEnd ?? active.selectionStart] : null
    const t = this.#t
    view.lang = this.#lang
    this.#drawing = true
    if (this.#phase === 'idle') redraw(view, [])
    else if (this.#phase === 'loading') redraw(view, [h('p', { role: 'status' }, t.loading)])
    else if (this.#phase === 'failed') redraw(view, [h('p', { role: 'alert', class: 'error' }, this.#failure?.() ?? t.loadFailed)])
    else {
      redraw(view, this.#main())
      const panel = typeof this.#media === 'object' ? this.#media?.panel() : null
      if (panel && !panel.isConnected) view.querySelector('.media')?.replaceWith(panel)
      this.#syncStepper()
    }
    this.#drawing = false
    if (typeof this.#media === 'object' && this.#phase === 'ready') this.#media?.paint()
    if (this.#phase === 'ready') this.#bm?.syncView()
    if (focusKey) {
      const el = this.#root.querySelector<HTMLElement & { setSelectionRange?: (a: number, b: number) => void }>(`[data-focus="${focusKey}"]`)
      if (el && el !== this.#root.activeElement) {
        el.focus()
        if (caret) try { el.setSelectionRange?.(caret[0] as number, caret[1] as number) } catch { /* not a text field */ }
      }
    }
  }

  /** The arrows are there only when the steps do not fit; the open step is brought into view when it changes. */
  #syncStepper(): void {
    const row = this.#view.querySelector<HTMLElement>('.stepper-row')
    const ol = row?.querySelector<HTMLElement>('ol')
    if (!row || !ol) return
    const [left, right] = row.querySelectorAll<HTMLButtonElement>('.step-arrow')
    if (!left || !right) return
    left.hidden = right.hidden = ol.scrollWidth <= row.clientWidth + 1
    const li = ol.querySelector<HTMLElement>('[aria-current=step]')?.closest('li')
    if (li && this.#stepSeen !== this.#step) {
      this.#stepSeen = this.#step
      const from = li.offsetLeft - ol.offsetLeft
      // clear of the faded edge
      if (from - 36 < ol.scrollLeft) ol.scrollLeft = from - 36
      else if (from + li.offsetWidth + 36 > ol.scrollLeft + ol.clientWidth) ol.scrollLeft = from + li.offsetWidth + 36 - ol.clientWidth
    }
    left.disabled = ol.scrollLeft <= 1
    right.disabled = ol.scrollLeft + ol.clientWidth >= ol.scrollWidth - 1
  }

  #main(): Node[] {
    const catalog = this.#catalog
    if (!catalog) return []
    const t = this.#t
    const steps = this.#steps()
    const current = this.#step === REVIEW ? REVIEW : steps.find((s) => s.id === this.#step)?.id ?? steps[0]?.id ?? REVIEW
    const index = current === REVIEW ? steps.length : steps.findIndex((s) => s.id === current)
    const allIssues = collectIssues(catalog, this.#config, this.#lang)
    const byQ = issuesByQuestion(allIssues)
    const reachable = new Set(steps.flatMap((s) => questionsOf(s).map((q) => q.code)))
    const currentStep = current === REVIEW ? undefined : (steps[index] as Step | undefined)
    const stepCodes = currentStep ? new Set(questionsOf(currentStep).map((q) => q.code)) : new Set<string>()
    const isStepError = (i: Issue) => i.kind === 'conflict' || i.kind === 'number' || i.kind === 'text'
    const stepProblems = currentStep
      ? allIssues.filter((i) => isStepError(i) && (i.questions.some((q) => stepCodes.has(q)) || !i.questions.some((q) => reachable.has(q))))
      : []
    const items = [...steps.map((s, i) => ({ id: s.id, title: s.title || t.reviewTitle, status: stepStatus(s, this.#config, catalog) as string, i })), { id: REVIEW, title: t.reviewTitle, status: this.#config?.complete ? 'done' : 'todo', i: steps.length }]
    const showStepper = items.length > 2 || (items.length === 2 && steps[0]?.title !== '')
    const warnHere = currentStep && this.#warnedStep === current && stepProblems.length > 0
    const nextItem = items[index + 1]
    const nextLabel = index === items.length - 2 ? t.review : t.next
    // before the first reply nobody knows which questions apply: none is drawn, so none is pushed away by those the reply adds
    const waiting = !this.#config && current !== REVIEW
    const body = waiting ? h('div', { class: 'questions waiting', 'aria-busy': 'true' }) : current === REVIEW
      ? this.#reviewBody(steps)
      : h('div', { class: 'questions' },
          warnHere ? this.#issueSummary(stepProblems, reachable, 'problems', true) : null,
          this.#stepBody(currentStep as Step, byQ),
        )
    if (typeof this.#media === 'object') this.#media?.step(current, steps[index]?.defaultView)
    const wide = this.#wide
    const media = this.#mediaPanel()
    const price = this.#pricePanel()
    const { live: statusLive, panel: statusPanel } = this.#statusPanel(allIssues, reachable)
    const total = this.#config?.price?.total
    const last = index >= items.length - 1
    const blockingCount = allIssues.filter(isBlocking).length
    const charged = Boolean(this.#pd?.hasPositiveCharges) && blockingCount === 0
    const heading = h('h2', { 'tabindex': '-1', 'data-focus': 'top' }, current === REVIEW ? t.reviewTitle : (steps[index]?.title || t.price))
    const onNext = () => {
      if (!nextItem) return
      if (stepProblems.length && this.#warnedStep !== current) {
        this.#warnedStep = current
        this.#render()
        this.#root.querySelector<HTMLElement>('[data-focus="error-summary"]')?.focus()
        return
      }
      this.#go(nextItem.id)
    }
    const barNote = [this.#vatLabel(), charged ? t.exclServices : ''].filter(Boolean).join(', ')
    const barSum = !wide
      ? (total
          ? h('strong', { class: 'sum', 'data-testid': 'bar-total' }, this.#money(total), barNote ? h('small', { class: 'vat' }, ` ${barNote}`) : null)
          : h('span', { class: 'sum hint', 'data-testid': 'bar-total' }, t.noPriceYet))
      : null
    const nav = h('div', { class: 'nav', part: 'nav', ...(!wide ? { 'data-testid': 'price-bar' } : {}) },
      h('button', { type: 'button', class: 'btn', part: 'button', 'data-focus': 'back', disabled: index <= 0, onclick: () => this.#go(items[index - 1]?.id ?? REVIEW) }, t.back),
      barSum,
      last ? null : h('button', { type: 'button', class: 'btn primary', part: 'button primary', 'data-focus': 'next', onclick: onNext }, nextLabel))
    const warnNote = warnHere && nextItem ? h('p', { role: 'status', class: 'hint' }, fill(t.warnNext, { n: stepProblems.length, next: nextLabel })) : null
    const stepButton = (it: (typeof items)[number]) =>
      h('button', { type: 'button', class: 'step', part: 'step', 'data-status': it.status, 'data-focus': `step-${it.id}`, ...(it.id === current ? { 'aria-current': 'step' } : {}), onclick: () => this.#go(it.id) },
        h('span', { class: 'step-title' }, it.title))
    const arrow = (side: string, name: string, sign: string, way: number) =>
      h('button', { type: 'button', class: 'btn step-arrow', part: 'button', 'data-focus': `step-${side}`, 'aria-label': name, title: name, onclick: () => {
        const ol = this.#view.querySelector('.stepper')
        ol?.scrollBy({ left: way * Math.max(120, ol.clientWidth * 0.6), behavior: 'smooth' })
      } }, sign)
    const stepper = showStepper
      ? (wide
          ? h('nav', { 'aria-label': t.steps, part: 'stepper', class: 'stepper-row' },
              arrow('left', t.stepsLeft, '‹', -1),
              h('ol', { class: 'stepper', onscroll: () => this.#syncStepper() }, ...items.map((it) => h('li', {}, stepButton(it)))),
              arrow('right', t.stepsRight, '›', 1))
          : h('nav', { 'aria-label': t.steps, part: 'stepper', class: 'stepper-mobile' },
              h('div', { class: 'stepper-mobile-bar' },
                h('div', { class: 'stepper-mobile-info' },
                  h('strong', {}, fill(t.stepOf, { n: index + 1, total: items.length })),
                  h('span', { class: 'help' }, items[index]?.title ?? '')),
                h('button', {
                  type: 'button',
                  class: 'btn',
                  part: 'button',
                  'data-focus': 'stepper-toggle',
                  'aria-expanded': String(this.#stepperOpen),
                  'aria-controls': 'stepper-sheet',
                  onclick: () => { this.#stepperOpen = !this.#stepperOpen; this.#render() },
                }, t.stepsShort)),
              this.#stepperOpen
                ? h('ol', { id: 'stepper-sheet', class: 'stepper-sheet' }, ...items.map((it) => h('li', {}, stepButton(it))))
                : null))
      : null
    return [
      h('slot', { name: 'header' }),
      stepper,
      this.#linkBanners(),
      this.#banner ? h('p', { role: 'alert', class: 'error' }, this.#banner()) : null,
      // a narrow element puts the product first and the price last, in the order they are read; the way on stays at the bottom of the screen
      wide
        ? h('div', { class: 'layout wide' }, h('div', { class: 'main' }, heading, h('slot', { name: 'before-questions' }), body, waiting ? null : nav, warnNote, waiting ? null : h('slot', { name: 'after-questions' })), h('aside', { class: 'aside' }, media, price, statusPanel))
        : h('div', { class: 'layout narrow' }, media, h('div', { class: 'main' }, heading, h('slot', { name: 'before-questions' }), body, waiting ? null : h('slot', { name: 'after-questions' })), price, statusPanel, nav, warnNote),
      statusLive,
    ].filter((n): n is HTMLElement => n !== null)
  }

  #stepBody(step: Step, byQ: Map<string, Issue[]>): Node {
    const catalog = this.#catalog as Catalog
    const out: Node[] = []
    // a title that repeats the one above it is said once
    if (step.help) out.push(h('p', { class: 'help' }, step.help))
    for (const sec of step.sections) {
      out.push(h('section', {}, sec.title && sec.title !== step.title ? h('h3', {}, sec.title) : null, sec.help ? h('p', { class: 'help' }, sec.help) : null,
        ...sec.groups.map((g) => h('div', { class: 'questions' }, g.title && g.title !== sec.title && g.title !== step.title ? h('h4', {}, g.title) : null, g.help ? h('p', { class: 'help' }, g.help) : null, ...g.questions.map((q) => this.#question(q, catalog, byQ.get(q.code) ?? []))))))
    }
    return h('div', { class: 'questions' }, ...out)
  }

  #question(q: Question, catalog: Catalog, issues: Issue[]): Node {
    return q.kind === 'feature' ? this.#featureQuestion(q, catalog, issues) : q.kind === 'number' ? this.#numberQuestion(q.code, catalog, issues) : this.#textQuestion(q.code, q.control, catalog, issues)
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

  #featureQuestion(q: Extract<Question, { kind: 'feature' }>, catalog: Catalog, issues: Issue[]): Node {
    const t = this.#t
    const f = catalog.feature(q.code)
    const state = this.#config?.features[q.code]
    if (!f || !state) return h('div')
    const selected = this.#chosen(q.code)
    const status = statusOf(q, this.#config, catalog)
    const idx = f.idx
    const only = f.kind === 'single_choice' && f.options.length === 1 && selected.length === 1
    if (only) return h('div', { class: 'question', part: 'question', 'data-status': status }, h('span', { class: 'help' }, `${f.name}: `), h('strong', {}, state.optionList[0]?.name ?? ''))
    const rows: Node[] = []
    const described = `q${idx}-msg`
    const unblockPanel = (featureCode: string, optionCode: string): Node | null => {
      const key = `${featureCode}:${optionCode}`
      const loaded = this.#unblockUi?.panel(featureCode, optionCode)
      if (loaded) return loaded
      if (this.#unblockFailedKey === key) {
        return h('div', { class: 'unblock-box', 'data-unblock-panel': key },
          h('p', { class: 'error' }, t.unblockFailed),
          h('div', { class: 'unblock-actions' }, h('button', { type: 'button', class: 'btn', part: 'button', 'data-unblock-cancel': key, onclick: () => { this.#unblockFailedKey = null; this.#render() } }, t.cancel)))
      }
      return h('button', { type: 'button', class: 'link-btn unblock-btn', 'data-focus': `unblock-${key}`, 'data-unblock': key, onclick: () => void this.#resolveBlocked(featureCode, optionCode) }, t.unblockAction)
    }
    const alt = f.kind !== 'multi_choice' ? (this.#alts[q.code] ?? this.#config?.alternatives[q.code]) : undefined
    const waits = this.#probing && !alt && f.kind !== 'multi_choice' && selected.length > 0
    // one row of choices keeps its shape: why an option is not available is said below the row
    const below: Node[] = []
    const optionRow = (o: HydratedOption, kind: 'radio' | 'checkbox', name: string, onPick: () => void) => {
      const on = selected.includes(o.code)
      const altReasons = alt?.reasons[o.code]
      const unavailable = !on && (alt ? !alt.availableOptions.includes(o.code) : !waits && o.state === 'unavailable')
      const why = unavailable ? this.#reasonText(altReasons?.[0] ?? o.reasons[0], catalog) : null
      const pic = catalog.option(q.code, o.code)?.picture
      const id = `q${idx}-o${catalog.option(q.code, o.code)?.idx}`
      const input = h('input', { type: kind, id, name, value: o.code, 'data-focus': id, ...(on ? { checked: true } : {}), ...(unavailable ? { 'aria-disabled': 'true' } : {}), ...(why ? { 'aria-describedby': `${id}-why` } : {}),
        onclick: (e) => { if (unavailable) e.preventDefault() },
        onchange: () => { if (!unavailable) onPick() } })
      const label = h('label', { class: 'option', for: id, ...(unavailable ? { 'aria-disabled': 'true', 'data-unavailable': '' } : {}) }, input,
        pic ? h('span', { class: pic.kind === 'svg' ? 'opt-box opt-swatch' : 'opt-box opt-photo', 'data-sha-box': pic.sha256 }, h('img', { alt: '', class: pic.kind === 'svg' ? 'opt-swatch' : 'opt-photo', 'data-sha': pic.sha256, hidden: true })) : null,
        h('span', { class: 'text' }, h('span', {}, o.name), why && q.control !== 'segmented' ? h('span', { class: 'why', id: `${id}-why` }, why) : null))
      if (q.control === 'segmented') {
        if (unavailable) below.push(h('div', { class: 'option-note' }, h('span', { class: 'why', id: `${id}-why` }, `${o.name}: ${why}`), ' ', unblockPanel(q.code, o.code)))
        return label
      }
      return h('div', { class: 'option-wrap' }, label, unavailable ? unblockPanel(q.code, o.code) : null)
    }
    if (q.control === 'checkbox') {
      const off = state.optionList[0]
      const on = state.optionList[1]
      if (!off || !on) return h('div')
      const checked = selected.includes(on.code)
      const onUnavailable = !checked && (alt ? !alt.availableOptions.includes(on.code) : !waits && on.state === 'unavailable')
      const reason = onUnavailable ? this.#reasonText(alt?.reasons[on.code]?.[0] ?? on.reasons[0], catalog) : null
      return h('div', { class: 'question', part: 'question', 'data-status': status }, h('label', { class: 'option' },
        h('input', { type: 'checkbox', 'data-focus': `q${idx}-bool`, ...(checked ? { checked: true } : {}), ...(reason ? { 'aria-disabled': 'true' } : {}), onclick: (e) => { if (reason) e.preventDefault() }, onchange: () => { if (!reason) this.#choose(q.code, checked ? off.code : on.code) } }),
        h('span', { class: 'text' }, h('span', {}, f.name), reason ? h('span', { class: 'why' }, reason) : null)))
    }
    let control: Node
    if (q.control === 'dropdown') {
      const select = h('select', { 'data-focus': `q${idx}-sel`, 'aria-label': f.name, onchange: (e) => { const v = (e.target as HTMLSelectElement).value; if (v) this.#choose(q.code, v) } },
        selected.length ? null : h('option', { value: '', selected: true }, t.chooseOne),
        ...state.optionList.map((o) => {
          const un = !selected.includes(o.code) && (alt ? !alt.availableOptions.includes(o.code) : !waits && o.state === 'unavailable')
          const reason = un ? this.#reasonText(alt?.reasons[o.code]?.[0] ?? o.reasons[0], catalog) : null
          return h('option', { value: o.code, ...(selected.includes(o.code) ? { selected: true } : {}), ...(un ? { disabled: true } : {}) }, reason ? `${o.name} — ${reason}` : o.name)
        }))
      control = select
    } else if (q.control === 'checkboxes') {
      for (const o of state.optionList) rows.push(optionRow(o, 'checkbox', `q${idx}`, () => this.#toggle(q.code, o.code)))
      control = h('div', { class: 'options' }, ...rows)
    } else {
      for (const o of state.optionList) rows.push(optionRow(o, 'radio', `q${idx}`, () => this.#choose(q.code, o.code)))
      control = h('div', { class: q.control === 'segmented' ? 'options segmented' : 'options' }, ...rows)
      if (below.length) control = h('div', {}, control, ...below)
    }
    const isSet = f.kind === 'multi_choice' && f.minSelect !== f.maxSelect
    const limits = f.kind === 'multi_choice' ? limitsText(f.minSelect ?? 0, f.maxSelect ?? null, this.#lang) : null
    return h('fieldset', { class: 'question', part: 'question', 'data-status': status, 'data-q': q.code, tabindex: '-1', 'aria-describedby': described },
      h('legend', {}, f.name),
      limits ? h('p', { class: 'hint' }, limits) : null,
      control,
      isSet ? h('label', { class: 'option hint' }, h('input', { type: 'checkbox', 'data-focus': `q${idx}-fin`, ...(state.isFinished ? { checked: true } : {}), onchange: (e) => this.#finish(q.code, (e.target as HTMLInputElement).checked) }), h('span', {}, finishedText(f.name, this.#lang))) : null,
      h('div', { id: described }, ...this.#issueNodes(issues, `q${idx}`)))
  }

  #numberQuestion(code: string, catalog: Catalog, issues: Issue[]): Node {
    const t = this.#t
    const q = catalog.number(code)
    if (!q) return h('div')
    const n = this.#config?.numbers[code]
    const value = n ? n.value : (this.#answers[code] as number | null | undefined) ?? undefined
    const rawNum = catalog.document.numbers?.find((x) => x.code === code)
    const display = q.display === 'date' || q.display === 'time' || q.display === 'year' ? q.display : 'number'
    const shown = this.#drafts.get(code) ?? (value === undefined ? '' : display === 'date' ? isoFromDays(value) ?? '' : display === 'time' ? hmFromMinutes(value) ?? '' : formatScaled(value, q.scale))
    const placeholder = display !== 'date' && display !== 'time' && q.defaultValue !== null && q.defaultValue !== undefined ? formatScaled(q.defaultValue, q.scale) : undefined
    const localProblem = this.#problems.get(code)?.() ?? null
    const id = `n-${q.idx}`
    const qIssues = issues.filter((i) => i.kind !== 'number' || !localProblem)
    const hasProblem = Boolean(localProblem) || qIssues.some((i) => i.kind === 'number' || i.kind === 'conflict')
    const range = display === 'number' || display === 'year' ? (q.min !== undefined && q.max !== undefined ? fill(q.step && q.step !== 1 ? t.numberRangeStep : t.numberRange, { min: formatScaled(q.min, q.scale), max: formatScaled(q.max, q.scale), unit: q.unit ? ` ${q.unit}` : '', step: formatScaled(q.step ?? 1, q.scale) }) : '') : ''
    const status = statusOf({ kind: 'number', code }, this.#config, catalog)
    const v = (e: Event) => (e.target as HTMLInputElement).value
    return h('div', { class: 'question', part: 'question', 'data-status': status, 'data-q': code, tabindex: '-1' },
      h('label', { class: 'field', for: id }, h('span', {}, q.name, q.required ? '' : ` (${t.optional})`),
        h('span', { class: 'row' },
          h('input', { id, 'data-focus': id, type: display === 'date' ? 'date' : display === 'time' ? 'time' : 'text', ...(display === 'number' || display === 'year' ? { inputmode: q.scale > 0 ? 'decimal' : 'numeric' } : {}), ...(placeholder !== undefined ? { placeholder } : {}), value: shown, ...(hasProblem ? { 'aria-invalid': 'true' } : {}), 'aria-describedby': `${id}-msg`, oninput: (e) => this.#numberInput(code, v(e), (e as InputEvent).inputType === 'insertFromPaste' ? 0 : NUMBER_DEBOUNCE_MS), onkeydown: (e) => { if ((e as KeyboardEvent).key === 'Enter') this.#numberInput(code, v(e), 0) }, onblur: (e) => this.#numberInput(code, v(e), 0, true) }),
          q.unit ? h('span', { class: 'unit', 'aria-hidden': 'true' }, q.unit) : null)),
      h('div', { id: `${id}-msg` }, rawNum?.help ? h('p', { class: 'help' }, rawNum.help) : null, range ? h('p', { class: 'hint' }, range + (q.unit && display !== 'number' ? ` ${q.unit}` : '')) : null, localProblem ? h('p', { class: 'error', role: 'alert' }, localProblem) : null, ...this.#issueNodes(qIssues, id)))
  }

  #textQuestion(code: string, control: 'input' | 'textarea', catalog: Catalog, issues: Issue[]): Node {
    const t = this.#t
    const q = catalog.text(code)
    if (!q) return h('div')
    const cur = this.#config?.texts[code]
    const shown = this.#drafts.get(code) ?? (cur ? cur.value : (this.#answers[code] as string | null | undefined)) ?? ''
    const trimmedCount = [...shown.replace(/^[ \n]+|[ \n]+$/g, '')].length
    const hasProblem = issues.some((i) => i.kind === 'text' || i.kind === 'conflict')
    const id = `t-${q.idx}`
    const rangeHint = textLimitText(q.maxLength, constraintLabel(q.constraintKind, q.form, this.#lang), q.defaultValue, this.#lang)
    const placeholder = q.placeholder ?? (q.defaultValue || undefined)
    const common = { id, 'data-focus': id, ...(placeholder ? { placeholder } : {}), 'aria-describedby': `${id}-msg`, ...(hasProblem ? { 'aria-invalid': 'true' } : {}), oninput: (e: Event) => this.#textInput(code, (e.target as HTMLInputElement).value), ...(control === 'input' ? { onkeydown: (e: Event) => { if ((e as KeyboardEvent).key === 'Enter') this.#textInput(code, (e.target as HTMLInputElement).value, 0) } } : {}), onblur: (e: Event) => this.#textInput(code, (e.target as HTMLInputElement).value, 0, true) }
    const field = control === 'textarea' ? h('textarea', { ...common }, shown) : h('input', { ...common, type: 'text', value: shown })
    const status = statusOf({ kind: 'text', code, control }, this.#config, catalog)
    return h('div', { class: 'question', part: 'question', 'data-status': status, 'data-q': code, tabindex: '-1' },
      h('label', { class: 'field', for: id }, h('span', {}, q.name, q.required ? '' : ` (${t.optional})`), field),
      h('div', { id: `${id}-msg` }, q.help ? h('p', { class: 'help' }, q.help) : null, h('p', { class: 'hint' }, rangeHint), h('p', { class: 'hint' }, fill(t.textCount, { n: trimmedCount, max: q.maxLength })), ...this.#issueNodes(issues, id)))
  }

  // ---- price, pictures, review ---------------------------------------------------------------------------------------------------

  #money(m: { amountMinor: bigint; currency: string; fractionDigits: number }): string {
    return formatMoney(m.amountMinor, m.currency, this.#lang, { decimals: m.fractionDigits })
  }

  /**
   * "without VAT" beside a price, when the catalog document says its prices are without it, and only then: another value says
   * nothing (rule 305). No VAT is computed here; the quote does that.
   */
  #vatLabel(): string {
    const tax = this.#catalog?.document.price_tax
    return tax === 'excluded' ? this.#t.withoutVat : tax === 'included' ? this.#t.withVat : ''
  }

  #vat(): HTMLElement | null {
    const label = this.#vatLabel()
    return label ? h('small', { class: 'vat' }, ` ${label}`) : null
  }

  /** The place of the pictures and the drawing: an empty panel while its file loads, one plain sentence when it cannot be. */
  #mediaPanel(): Node | null {
    const m = this.#media
    const catalog = this.#catalog
    if (!m || !catalog) return null
    // the panel draws itself: this only marks its place, and #render puts it there
    if (typeof m === 'object') return h('section', { class: 'panel media', part: 'media', 'data-keep': true })
    if (!hasDrawing(catalog) && !onScreenViews(catalog).length) return null
    return h('section', { class: 'panel media', part: 'media' }, m === 'failed' ? h('p', { class: 'hint', role: 'status' }, this.#t.mediaFailed) : null)
  }

  #pricePanel(): Node {
    const t = this.#t
    const cfg = this.#config
    const catalog = this.#catalog as Catalog
    const price = cfg?.price
    const money = this.#money.bind(this)
    const doc = catalog.document
    const context = this.#session ? h('div', { class: 'row' },
      doc.currencies.length > 1 ? h('label', { class: 'field' }, t.currency, h('select', { 'data-focus': 'ctx-cur', onchange: (e) => this.#setContext(undefined, (e.target as HTMLSelectElement).value) }, ...doc.currencies.map((c) => h('option', { value: c.code, ...(c.code === this.#session?.options.currency ? { selected: true } : {}) }, c.code)))) : null,
      doc.regions.length > 1 ? h('label', { class: 'field' }, t.region, h('select', { 'data-focus': 'ctx-reg', onchange: (e) => this.#setContext((e.target as HTMLSelectElement).value, undefined) }, ...doc.regions.map((r) => h('option', { value: r.code, ...(r.code === this.#session?.options.region ? { selected: true } : {}) }, r.code)))) : null) : null
    const vals = cfg ? Object.values(cfg.values) : []
    const inlineValues = !price && vals.length
      ? h('div', { class: 'values' },
          h('h4', {}, t.valuesTitle),
          h('dl', { class: 'summary' }, ...vals.flatMap((v) => [
            h('dt', {}, v.name),
            h('dd', {}, `${formatNumber({ scaled: v.value, scale: v.scale }, this.#lang)}${v.unit ? ` ${v.unit}` : ''}`),
          ])))
      : null
    const breakdown = price
      ? h('details', {
          class: 'breakdown',
          'data-testid': 'price-breakdown',
          ...(this.#breakdownOpen ? { open: true } : {}),
          ontoggle: (e: Event) => {
            const open = (e.currentTarget as HTMLDetailsElement).open
            if (open === this.#breakdownOpen) return
            this.#breakdownOpen = open
            if (open && !this.#pd) this.#loadPriceDetails(catalog)
            this.#render()
          },
        },
          h('summary', { 'data-focus': 'price-breakdown' }, t.priceBreakdown),
          this.#breakdownOpen
            ? (this.#pd?.breakdownNode(this.#traceOpen, () => { this.#traceOpen = !this.#traceOpen; this.#render() }) ?? h('p', { class: 'hint', role: 'status' }, t.calculating))
            : null,
        )
      : null
    const priceNodes: Child[] = price
      ? [
          h('div', { class: 'price-head' },
            h('span', { class: 'price-label' }, price.recommended ? t.yourPrice : t.price),
            h('div', { class: 'total', part: 'total' }, money(price.total), this.#vat()),
          ),
          price.recommended
            ? h('div', { class: 'price-rec' },
                h('span', {}, t.recommendedPrice),
                h('span', { class: 'num', 'data-testid': 'recommended' }, money(price.recommended.total), this.#vat()),
              )
            : null,
          price.recurring.length
            ? h('div', { class: 'recurring' },
                h('h4', {}, t.recurringTitle),
                h('ul', {}, ...price.recurring.map((r) =>
                  h('li', {}, `${recurringLabel(r.period, this.#lang)}: ${formatNumber({ scaled: r.total.amountMinor, scale: r.total.fractionDigits }, this.#lang)}`, this.#vat()),
                )),
              )
            : null,
          this.#pd?.chargesNode() ?? null,
          breakdown,
        ]
      : [h('p', { class: 'hint' }, cfg ? t.makeRemainingChoices : t.calculating), inlineValues]
    return h('section', { class: 'panel', part: 'price', 'aria-live': 'polite', 'aria-label': t.price }, ...priceNodes, context, this.#bm?.summaryActions() ?? null, h('slot', { name: 'actions' }))
  }

  #setContext(region: string | undefined, currency: string | undefined): void {
    const s = this.#session
    const catalog = this.#catalog
    if (!s || !catalog) return
    this.#contextOverride = { region: region ?? s.options.region, currency: currency ?? s.options.currency }
    void this.#startSession(catalog, null)
  }

  #reviewBody(steps: Step[]): Node {
    const t = this.#t
    const cfg = this.#config
    const catalog = this.#catalog as Catalog
    const out: Node[] = [h('p', { class: 'help' }, this.#takesQuotes() ? t.reviewHelp : t.reviewOnly)]
    if (!cfg) return h('div', {}, ...out)
    if (cfg.status === 'invalid') {
      const c = cfg.conflicts[0]
      const names = c ? c.selections.map((s) => `${catalog.feature(s.feature)?.name ?? ''}: ${catalog.option(s.feature, s.option)?.name ?? ''}`).join('; ') : ''
      out.push(h('div', { class: 'banner', role: 'alert' }, names ? fill(t.conflictList, { names }) : t.conflictNone))
    }
    const rows: Node[] = []
    for (const f of cfg.featureList) {
      const chosen = this.#hidden.has(f.code) ? [] : this.#chosen(f.code)
      if (!chosen.length) continue
      rows.push(h('dt', {}, f.name), h('dd', {}, f.optionList.filter((o) => chosen.includes(o.code)).map((o) => o.name).join(', ')))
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

  /** Without a key or a quote address there is no form, and no sentence that promises one. */
  #takesQuotes(): boolean {
    return !!this.key && this.#quoteUrl() !== null
  }

  #quoteSection(cfg: Configuration): Node {
    const quote = this.#quoteForm(cfg)
    if (!this.#bm) return quote
    // the label of the order total is added here: `basket.js` is at its size budget (rule 281)
    const basket = this.#bm.panel()
    const vat = this.#vat()
    if (vat) (basket as Element).querySelector('.total')?.append(vat)
    return h('div', { class: 'questions' }, basket, quote)
  }

  #quoteForm(cfg: Configuration): Node {
    const t = this.#t
    const bm = this.#bm
    if (!this.#quoteUrl() || !this.#takesQuotes()) return h('div')
    if (this.#qf) return this.#qf.form(cfg)
    if (bm ? bm.size === 0 : !cfg.complete || !cfg.canFinalize) return bm ? h('div') : h('p', { class: 'hint' }, t.quoteIncomplete)
    this.#loadQuote(false)
    const loadingOpen = this.#qfLoading && this.#qfOpenWanted
    return h('button', { type: 'button', class: 'btn primary', part: 'button primary', 'data-focus': 'quote-open', ...(loadingOpen ? { disabled: true, 'aria-busy': 'true' } : {}), onclick: () => this.#loadQuote(true) }, t.requestQuote)
  }
}
