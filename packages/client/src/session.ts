// Race-safe Session with monotonic sequencing, microtask batching, and error isolation (FR-004, FR-005, FR-008).
import type {
  CurrentPointer,
  EvaluateRequest,
  EvaluateResponse,
  FeatureIdx,
  NumberAnswer,
  NumberIdx,
  OptionIdx,
  RulesetVersion,
  Selection,
  TextAnswer,
  TextIdx,
} from '@osnova-cpq/api-types'
import type { Catalog } from './catalog'
import {
  AbortError,
  ContractError,
  HttpError,
  InvalidAnswerError,
  NetworkError,
  OsnovaError,
} from './errors'
import { explainAnswered } from './explain'
import { hydrateConfiguration, type Configuration } from './hydrate'
import { messageFor } from './messages'
import type { Transport } from './transport'

export type WantPreset = 'browse' | 'price' | 'explain' | 'full'

export interface SessionOptions {
  region: string
  currency: string
  quantity?: number
  today?: number
  applyDefaults?: boolean
  /**
   * Questions left without an answer on purpose (a `d=1` link). Each request then fills the defaults of the other
   * visible questions without an answer (`fill_defaults`) and never of these while they stay unanswered and not hidden
   * (`left_empty`). Takes the place of `applyDefaults`.
   */
  leftEmpty?: string[]
  want?: WantPreset | ('domains' | 'why' | 'bom' | 'price' | 'price_detail' | 'price_trace')[]
  alternativesFor?: string[]
  /**
   * Reasons inside questions that already have an answer: the engine gives none there, so the session asks again with that
   * answer open and adds them to `options[code].reasons`. Costs one more request per such multiple-choice question, plus one
   * per twelve single choices. Needs `why` in `want`.
   */
  explainAnswered?: boolean
  initialAnswers?: Record<string, AnswerValue>
  /** Multiple-choice questions already declared final, as `finish` would; the first request carries them. */
  initialFinished?: string[]
  debounceMs?: number
  signal?: AbortSignal
  /**
   * `false` leaves the name of a price line the catalog does not name empty (''), so the integration can show its own
   * text in its language; the default keeps the English fallback "Price line N".
   */
  fallbackNames?: boolean
}

export type AnswerValue = string | string[] | number | null | undefined

export interface AnswerOptions {
  debounceMs?: number
  signal?: AbortSignal
}

interface Waiter {
  resolve: (config: Configuration) => void
  reject: (err: any) => void
  cleanup?: () => void
}

// Module functions rather than private methods: the minifier shortens their names (rule 108, the core bundle budget).

/**
 * A caller's place in a waiting list. An abort ends its wait at once, whichever list has taken it over by then (debounce, batch,
 * evaluation); it stays in that list, where settling it again does nothing.
 */
function waiterFor(signal: AbortSignal | undefined, resolve: Waiter['resolve'], reject: Waiter['reject']): Waiter {
  const waiter: Waiter = { resolve, reject }
  if (signal) {
    const onAbort = () => {
      waiter.cleanup?.()
      reject(new AbortError())
    }
    waiter.cleanup = () => signal.removeEventListener('abort', onAbort)
    signal.addEventListener('abort', onAbort)
  }
  return waiter
}

/** Ends each wait: with `err`, else with the configuration. */
function settle(waiters: Waiter[], config: Configuration | null, err: unknown): void {
  for (const w of waiters) {
    try {
      w.cleanup?.()
    } catch {}
    if (err) w.reject(err)
    else if (config) w.resolve(config)
  }
}

function checkFeature(catalog: Catalog, code: string): void {
  if (!catalog.feature(code)) {
    throw new InvalidAnswerError(`Feature "${code}" does not exist in catalog "${catalog.id}".`, code)
  }
}

/** The dense indexes of the feature codes the catalog has. */
const featureIdx = (catalog: Catalog, codes: Iterable<string>): FeatureIdx[] =>
  Array.from(codes).flatMap((code) => {
    const feat = catalog.feature(code)
    return feat ? [feat.idx as FeatureIdx] : []
  })

function toOsnovaError(err: unknown): OsnovaError {
  if (err instanceof OsnovaError) {
    return err
  }
  if (err instanceof Error) {
    if (/fetch|network|socket|econnrefused|abort/i.test(err.message)) {
      return new NetworkError(err.message, err)
    }
    return new ContractError(err.message, err)
  }
  return new ContractError(String(err))
}

export interface RebaseReport {
  previousVersion: string
  nextVersion: string
  dropped: string[]
}

export class Session {
  // Private names are short because the minifier keeps them in full (rule 108, the core bundle budget).
  private cat: Catalog
  readonly transport: Transport
  readonly options: SessionOptions

  private cfg: Configuration | null = null

  private readonly picks = new Map<string, string | string[]>()
  private readonly nums = new Map<string, number>()
  private readonly textAns = new Map<string, string>()
  private readonly done = new Set<string>()
  private readonly qErr = new Map<string, { code: string; message: string }>()

  private readonly subs = new Set<(config: Configuration) => void>()

  private seq = 0
  private ctl: AbortController | null = null

  private dead = false

  // Waiters awaiting configuration delivery
  private waiters: Waiter[] = []

  // Debounce state
  private dAnswers: Record<string, AnswerValue> = {}
  private dWaiters: Waiter[] = []
  private dTimer: any = null

  // Microtask batch state
  private batch: Record<string, AnswerValue> = {}
  private bWaiters: Waiter[] = []
  private bPromise: Promise<void> | null = null

  private flying = 0

  constructor(catalog: Catalog, transport: Transport, options: SessionOptions) {
    this.cat = catalog
    this.transport = transport
    this.options = { ...options }
    if (options.initialAnswers) {
      for (const [code, val] of Object.entries(options.initialAnswers)) {
        this.setAnswer(code, val)
      }
    }
    for (const code of options.initialFinished ?? []) {
      checkFeature(this.cat, code)
      this.done.add(code)
    }
  }

  get catalog(): Catalog {
    return this.cat
  }

  /** Re-bind this session to a newer catalog version, keeping all answers that still match by code. */
  rebase(newCatalog: Catalog): RebaseReport {
    const previousVersion = this.cat.version
    const dropped: string[] = []
    for (const [fCode, val] of Array.from(this.picks.entries())) {
      const all = ([] as string[]).concat(val)
      const kept = all.filter((opt) => newCatalog.option(fCode, opt) !== undefined)
      if (!newCatalog.feature(fCode) || kept.length !== all.length) dropped.push(fCode)
      if (!kept.length) this.picks.delete(fCode)
      else if (Array.isArray(val)) this.picks.set(fCode, kept)
    }
    for (const fCode of Array.from(this.done)) {
      if (newCatalog.feature(fCode)?.kind !== 'multi_choice') {
        this.done.delete(fCode)
        if (!dropped.includes(fCode)) dropped.push(fCode)
      }
    }
    for (const nCode of Array.from(this.nums.keys())) {
      if (!newCatalog.number(nCode)) {
        this.nums.delete(nCode)
        dropped.push(nCode)
      }
    }
    for (const tCode of Array.from(this.textAns.keys())) {
      if (!newCatalog.text(tCode)) {
        this.textAns.delete(tCode)
        dropped.push(tCode)
      }
    }
    this.cat = newCatalog
    return { previousVersion, nextVersion: newCatalog.version, dropped }
  }

  get inFlightCount(): number {
    return this.flying
  }

  get configuration(): Configuration | null {
    return this.cfg
  }

  validateAnswer(code: string, value: AnswerValue): void {
    const feat = this.catalog.feature(code)
    if (feat) {
      if (value === null || value === undefined) return
      if (Array.isArray(value) || typeof value === 'string') {
        for (const optCode of ([] as unknown[]).concat(value)) {
          if (typeof optCode !== 'string' || !this.catalog.option(code, optCode)) {
            throw new InvalidAnswerError(
              `Option "${optCode}" does not exist for feature "${code}".`,
              code
            )
          }
        }
        return
      }
      throw new InvalidAnswerError(
        `Answer for feature "${code}" must be a string or array of strings, got ${typeof value}.`,
        code
      )
    }

    const num = this.catalog.number(code)
    if (num) {
      if (value === null || value === undefined) return
      if (typeof value !== 'number') {
        throw new InvalidAnswerError(
          `Number answer for "${code}" must be an integer number, got ${typeof value}.`,
          code
        )
      }
      if (!Number.isSafeInteger(value)) {
        throw new InvalidAnswerError(
          `Number answer for "${code}" must be an integer in question scale (scale ${num.scale}), got ${value}.`,
          code
        )
      }
      return
    }

    const txt = this.catalog.text(code)
    if (txt) {
      if (value === null || value === undefined) return
      if (typeof value !== 'string') {
        throw new InvalidAnswerError(
          `Text answer for "${code}" must be a string, got ${typeof value}.`,
          code
        )
      }
      return
    }

    throw new InvalidAnswerError(
      `Question "${code}" does not exist in catalog "${this.catalog.id}".`,
      code
    )
  }

  setAnswer(code: string, value: AnswerValue): void {
    this.validateAnswer(code, value)

    const answered: Map<string, unknown> = this.catalog.feature(code)
      ? this.picks
      : this.catalog.number(code)
        ? this.nums
        : this.textAns
    if (answered !== this.picks) this.qErr.delete(code)
    if (value === null || value === undefined) answered.delete(code)
    else answered.set(code, value)
  }

  async answer(answers: Record<string, AnswerValue>, options?: AnswerOptions): Promise<Configuration> {
    if (this.dead) {
      return Promise.reject(new AbortError())
    }

    if (options?.signal?.aborted) {
      return Promise.reject(new AbortError())
    }

    for (const [code, val] of Object.entries(answers)) {
      this.validateAnswer(code, val)
    }

    // Debounced answering
    if (options?.debounceMs !== undefined && options.debounceMs > 0) {
      if (this.dTimer) {
        clearTimeout(this.dTimer)
        this.dTimer = null
      }

      Object.assign(this.dAnswers, answers)

      return new Promise<Configuration>((resolve, reject) => {
        this.dWaiters.push(waiterFor(options.signal, resolve, reject))

        this.dTimer = setTimeout(() => {
          const batch = this.dAnswers
          const waiters = this.dWaiters
          this.dAnswers = {}
          this.dWaiters = []
          this.dTimer = null

          this.applyAnswers(batch, waiters).catch((err) => settle(waiters, null, toOsnovaError(err)))
        }, options.debounceMs)
      })
    }

    // Non-debounced answering: flush any pending debounced answers immediately
    if (this.dTimer) {
      clearTimeout(this.dTimer)
      this.dTimer = null
    }
    const flushedDebounceAnswers = this.dAnswers
    const flushedDebounceWaiters = this.dWaiters
    this.dAnswers = {}
    this.dWaiters = []

    Object.assign(this.batch, flushedDebounceAnswers, answers)

    return new Promise<Configuration>((resolve, reject) => {
      const waiter = waiterFor(options?.signal, resolve, reject)
      this.bWaiters.push(...flushedDebounceWaiters, waiter)

      if (!this.bPromise) {
        this.bPromise = Promise.resolve().then(async () => {
          const batch = this.batch
          const waiters = this.bWaiters
          this.batch = {}
          this.bWaiters = []
          this.bPromise = null

          try {
            await this.applyAnswers(batch, waiters)
          } catch (err) {
            // An evaluation rejection reaches its waiters through settleAll, but a throw before the evaluation registered them
            // (or an evaluation refused up front) would leave them hanging: settle the batch here. Settling twice is harmless.
            settle(waiters, null, toOsnovaError(err))
          }
        })
      }
    })
  }

  private async applyAnswers(
    answers: Record<string, AnswerValue>,
    waiters?: Waiter[]
  ): Promise<Configuration> {
    for (const [code, val] of Object.entries(answers)) {
      this.setAnswer(code, val)
    }
    return this.evaluate(waiters ? { additionalWaiters: waiters } : undefined)
  }

  async unanswer(code: string): Promise<Configuration> {
    return this.answer({ [code]: undefined })
  }

  async finish(featureCode: string): Promise<Configuration> {
    checkFeature(this.catalog, featureCode)
    this.done.add(featureCode)
    return this.evaluate()
  }

  async unfinish(featureCode: string): Promise<Configuration> {
    checkFeature(this.catalog, featureCode)
    this.done.delete(featureCode)
    return this.evaluate()
  }

  async reset(featureCode?: string): Promise<Configuration> {
    if (featureCode !== undefined) {
      checkFeature(this.catalog, featureCode)
      // an answer still waiting to be sent goes too, or it would come back
      delete this.batch[featureCode]
      delete this.dAnswers[featureCode]
      this.picks.delete(featureCode)
      this.done.delete(featureCode)
      this.qErr.delete(featureCode)
      return this.evaluate()
    }
    this.batch = {}
    this.dAnswers = {}
    this.picks.clear()
    this.nums.clear()
    this.textAns.clear()
    this.done.clear()
    this.qErr.clear()
    return this.evaluate()
  }

  subscribe(listener: (config: Configuration) => void): () => void {
    this.subs.add(listener)
    if (this.cfg) {
      listener(this.cfg)
    }
    return () => {
      this.subs.delete(listener)
    }
  }

  toRequest(): EvaluateRequest {
    const selections: Selection[] = []

    for (const [featCode, val] of this.picks.entries()) {
      const feat = this.catalog.feature(featCode)
      if (!feat) continue
      for (const optCode of ([] as string[]).concat(val)) {
        const opt = this.catalog.option(featCode, optCode)
        if (opt) selections.push([feat.idx as FeatureIdx, opt.idx as OptionIdx])
      }
    }

    const numbers: NumberAnswer[] = []
    for (const [numCode, val] of this.nums.entries()) {
      const num = this.catalog.number(numCode)
      if (num) {
        numbers.push([num.idx as NumberIdx, val])
      }
    }

    const texts: TextAnswer[] = []
    for (const [txtCode, val] of this.textAns.entries()) {
      const txt = this.catalog.text(txtCode)
      if (txt) {
        texts.push([txt.idx as TextIdx, val])
      }
    }

    const finished = featureIdx(this.catalog, this.done)

    const want = this.options.want
    const wantItems: any[] = Array.isArray(want)
      ? [...want]
      : want === 'price'
        ? ['domains', 'price']
        : want === 'explain'
          ? ['domains', 'why']
          : want === 'full'
            ? ['domains', 'price', 'why', 'price_detail']
            : ['domains']

    const alternativesFor = featureIdx(this.catalog, this.options.alternativesFor ?? [])

    const unanswered = this.options.leftEmpty?.filter(
      (code) => !this.picks.get(code)?.length && !this.cfg?.hidden.has(code),
    )
    const leftEmpty = unanswered && featureIdx(this.catalog, unanswered)

    const req: EvaluateRequest = {
      v: 1,
      ruleset_version: this.catalog.version as RulesetVersion,
      context: {
        region: this.options.region,
        currency: this.options.currency,
      },
      selections,
      ...(finished.length > 0 ? { finished } : {}),
      ...(numbers.length > 0 ? { numbers } : {}),
      ...(texts.length > 0 ? { texts } : {}),
      ...(this.options.quantity !== undefined ? { quantity: this.options.quantity } : {}),
      ...(this.options.today !== undefined ? { today: this.options.today } : {}),
      ...(leftEmpty
        ? { fill_defaults: true, left_empty: leftEmpty, set_aside_refused: true }
        : this.options.applyDefaults !== undefined
          ? { apply_defaults: this.options.applyDefaults }
          : {}),
      ...(wantItems.length > 0 ? { want: wantItems } : {}),
      ...(alternativesFor.length > 0 ? { alternatives_for: alternativesFor } : {}),
    }

    return req
  }

  async evaluate(options?: {
    signal?: AbortSignal
    additionalWaiters?: Waiter[]
  }): Promise<Configuration> {
    if (this.dead) {
      return Promise.reject(new AbortError())
    }

    if (options?.signal?.aborted) {
      return Promise.reject(new AbortError())
    }

    // Abort previous in-flight HTTP request on the wire to free engine resources
    if (this.ctl) {
      this.ctl.abort()
      this.ctl = null
    }

    this.seq++
    const requestSeq = this.seq

    const controller = new AbortController()
    this.ctl = controller

    return new Promise<Configuration>((resolve, reject) => {
      this.waiters.push(waiterFor(options?.signal, resolve, reject))
      if (options?.additionalWaiters) {
        this.waiters.push(...options.additionalWaiters)
      }

      this.evaluateOnce(requestSeq, controller, 0).catch((err) => {
        if (requestSeq === this.seq) {
          settle(this.waiters.splice(0), null, toOsnovaError(err))
        }
      })
    })
  }

  private async evaluateOnce(
    requestSeq: number,
    controller: AbortController,
    resendCount: number,
    rebased = false,
  ): Promise<void> {
    const req = this.toRequest()
    const maxResends = (req.numbers?.length ?? 0) + (req.texts?.length ?? 0)

    this.flying++
    try {
      const reply = await this.transport.post<EvaluateResponse>('/v1/evaluate', req, {
        signal: controller.signal,
      })

      // Monotonic guard: discard superseded replies
      if (requestSeq !== this.seq) {
        return
      }

      const questionErrorsObj: Record<string, { code: string; message: string }> = {}
      for (const [k, v] of this.qErr.entries()) {
        questionErrorsObj[k] = v
      }
      if (reply.refused?.numbers) {
        for (const [idx, code] of reply.refused.numbers) {
          const q = this.catalog.numberByIdx(idx)
          if (q) questionErrorsObj[q.code] = { code, message: messageFor(code).sentence }
        }
      }
      if (reply.refused?.texts) {
        for (const [idx, code] of reply.refused.texts) {
          const q = this.catalog.textByIdx(idx)
          if (q) questionErrorsObj[q.code] = { code, message: messageFor(code).sentence }
        }
      }

      const config = hydrateConfiguration(
        this.catalog,
        reply,
        req.selections,
        Array.from(this.done),
        questionErrorsObj,
        [],
        this.options.fallbackNames !== false,
        req.numbers
      )

      if (this.options.explainAnswered) {
        await explainAnswered(this.catalog, config, req, (probe) =>
          this.transport.post<EvaluateResponse>('/v1/evaluate', probe, { signal: controller.signal }),
        )
        if (requestSeq !== this.seq || this.dead) return
      }
      this.cfg = config

      // Notify subscribers
      for (const sub of this.subs) {
        try {
          sub(this.cfg)
        } catch (e) {
          console.error('Error in Session subscriber:', e)
        }
      }

      // Settle all pending waiters with this newest configuration (Item 1 & Item 2)
      settle(this.waiters.splice(0), this.cfg, null)
    } catch (err: unknown) {
      // If this request was superseded by a newer one, drop the error completely (Item 2 & Item 3)
      if (requestSeq !== this.seq) {
        return
      }

      if (err instanceof AbortError) {
        // Only reject if session was destroyed or caller aborted
        if (this.dead) {
          settle(this.waiters.splice(0), null, err)
        }
        return
      }

      // Isolate refused inputs (rules 75 & 95) with exact attribution (Item 4)
      if (err instanceof HttpError) {
        // each code is tied to its own list's field (rule 109)
        const isNumber = err.code === 'NUMBER_OUT_OF_RANGE' || err.code === 'NUMBER_OFF_STEP'
        if (isNumber || err.code === 'TEXT_TOO_LONG' || err.code === 'TEXT_INVALID') {
          const match = (isNumber ? /^numbers\[(\d+)\]$/ : /^texts\[(\d+)\]$/).exec(err.field ?? '')
          const failed = match && (isNumber ? req.numbers : req.texts)?.[Number(match[1])]
          if (failed && resendCount < maxResends) {
            const question = isNumber ? this.catalog.numberByIdx(failed[0]) : this.catalog.textByIdx(failed[0])
            if (question) {
              this.qErr.set(question.code, { code: err.code, message: err.userMessage })
              ;(isNumber ? this.nums : this.textAns).delete(question.code)
              return this.evaluateOnce(requestSeq, controller, resendCount + 1)
            }
          }
        }
        if (!rebased && this.catalog.id && (err.code === 'UNKNOWN_RULESET' || err.status === 401)) {
          try {
            const pointer = await this.transport.get<CurrentPointer>(
              `/v1/catalog/current/${this.catalog.id}`,
              { signal: controller.signal },
            )
            const docRes = await this.transport.getCatalogWithEtag(
              `/v1/catalog/${pointer.version}`,
              undefined,
              controller.signal,
            )
            if (docRes.data) {
              const nextCatalog = this.catalog.successor(docRes.data, pointer.version)
              this.rebase(nextCatalog)
              return this.evaluateOnce(requestSeq, controller, 0, true)
            }
          } catch (rebaseErr) {
            if (rebaseErr instanceof AbortError) {
              if (this.dead) settle(this.waiters.splice(0), null, rebaseErr)
              return
            }
          }
        }
      }

      // Permanent failure on the latest request: convert to OsnovaError and reject all waiters
      settle(this.waiters.splice(0), null, toOsnovaError(err))
      return
    } finally {
      this.flying = Math.max(0, this.flying - 1)
    }
  }

  destroy(): void {
    this.dead = true

    if (this.dTimer) {
      clearTimeout(this.dTimer)
      this.dTimer = null
    }

    if (this.ctl) {
      this.ctl.abort()
      this.ctl = null
    }

    const abortErr = new AbortError()
    const allWaiters = [
      ...this.dWaiters,
      ...this.bWaiters,
      ...this.waiters,
    ]

    this.dWaiters = []
    this.bWaiters = []
    this.waiters = []

    settle(allWaiters, null, abortErr)

    this.subs.clear()
  }
}
