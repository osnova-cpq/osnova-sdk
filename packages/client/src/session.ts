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
import type { Transport } from './transport'

export type WantPreset = 'browse' | 'price' | 'explain' | 'full'

export interface SessionOptions {
  region: string
  currency: string
  quantity?: number
  today?: number
  applyDefaults?: boolean
  /**
   * Questions left without an answer on purpose (a `d=1` link, feature 044). Each request then fills the defaults of the other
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
  signal?: AbortSignal | undefined
  cleanup?: () => void
}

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
      if (!this.cat.feature(code)) {
        throw new InvalidAnswerError(`Feature "${code}" does not exist in catalog "${this.cat.id}".`, code)
      }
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
      const feat = newCatalog.feature(fCode)
      if (!feat) {
        this.picks.delete(fCode)
        dropped.push(fCode)
      } else if (typeof val === 'string') {
        if (!newCatalog.option(fCode, val)) {
          this.picks.delete(fCode)
          dropped.push(fCode)
        }
      } else if (Array.isArray(val)) {
        const kept = val.filter((opt) => newCatalog.option(fCode, opt) !== undefined)
        if (kept.length !== val.length) dropped.push(fCode)
        if (kept.length > 0) this.picks.set(fCode, kept)
        else this.picks.delete(fCode)
      }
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
      if (Array.isArray(value)) {
        for (const optCode of value) {
          if (typeof optCode !== 'string' || !this.catalog.option(code, optCode)) {
            throw new InvalidAnswerError(
              `Option "${optCode}" does not exist for feature "${code}".`,
              code
            )
          }
        }
        return
      }
      if (typeof value === 'string') {
        if (!this.catalog.option(code, value)) {
          throw new InvalidAnswerError(
            `Option "${value}" does not exist for feature "${code}".`,
            code
          )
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

    if (this.catalog.feature(code)) {
      if (value === null || value === undefined) {
        this.picks.delete(code)
      } else if (Array.isArray(value) || typeof value === 'string') {
        this.picks.set(code, value)
      }
    } else if (this.catalog.number(code)) {
      this.qErr.delete(code)
      if (value === null || value === undefined) {
        this.nums.delete(code)
      } else if (typeof value === 'number') {
        this.nums.set(code, value)
      }
    } else if (this.catalog.text(code)) {
      this.qErr.delete(code)
      if (value === null || value === undefined) {
        this.textAns.delete(code)
      } else if (typeof value === 'string') {
        this.textAns.set(code, value)
      }
    }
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
        const waiter: Waiter = { resolve, reject, signal: options?.signal }
        if (options?.signal) {
          const onAbort = () => {
            const idx = this.dWaiters.indexOf(waiter)
            if (idx >= 0) {
              this.dWaiters.splice(idx, 1)
              waiter.cleanup?.()
              reject(new AbortError())
            }
          }
          const cleanup = () => {
            options.signal!.removeEventListener('abort', onAbort)
          }
          waiter.cleanup = cleanup
          options.signal.addEventListener('abort', onAbort)
        }
        this.dWaiters.push(waiter)

        this.dTimer = setTimeout(() => {
          const batch = this.dAnswers
          const waiters = this.dWaiters
          this.dAnswers = {}
          this.dWaiters = []
          this.dTimer = null

          this.applyAnswers(batch, waiters).catch((err) => this.rejectAll(waiters, toOsnovaError(err)))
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
      const waiter: Waiter = { resolve, reject, signal: options?.signal }
      if (options?.signal) {
        const onAbort = () => {
          const idx = this.bWaiters.indexOf(waiter)
          if (idx >= 0) {
            this.bWaiters.splice(idx, 1)
            waiter.cleanup?.()
            reject(new AbortError())
          }
        }
        const cleanup = () => {
          options.signal!.removeEventListener('abort', onAbort)
        }
        waiter.cleanup = cleanup
        options.signal.addEventListener('abort', onAbort)
      }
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
            this.rejectAll(waiters, toOsnovaError(err))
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
    const feat = this.catalog.feature(featureCode)
    if (!feat) {
      return Promise.reject(
        new InvalidAnswerError(
          `Feature "${featureCode}" does not exist in catalog "${this.catalog.id}".`,
          featureCode
        )
      )
    }
    this.done.add(featureCode)
    return this.evaluate()
  }

  async unfinish(featureCode: string): Promise<Configuration> {
    const feat = this.catalog.feature(featureCode)
    if (!feat) {
      return Promise.reject(
        new InvalidAnswerError(
          `Feature "${featureCode}" does not exist in catalog "${this.catalog.id}".`,
          featureCode
        )
      )
    }
    this.done.delete(featureCode)
    return this.evaluate()
  }

  async reset(featureCode?: string): Promise<Configuration> {
    if (featureCode !== undefined) {
      const feat = this.catalog.feature(featureCode)
      if (!feat) {
        return Promise.reject(
          new InvalidAnswerError(
            `Feature "${featureCode}" does not exist in catalog "${this.catalog.id}".`,
            featureCode
          )
        )
      }
      this.picks.delete(featureCode)
      this.done.delete(featureCode)
      this.qErr.delete(featureCode)
      return this.evaluate()
    }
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

      if (Array.isArray(val)) {
        for (const optCode of val) {
          const opt = this.catalog.option(featCode, optCode)
          if (opt) selections.push([feat.idx as FeatureIdx, opt.idx as OptionIdx])
        }
      } else {
        const opt = this.catalog.option(featCode, val)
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

    const finished: FeatureIdx[] = []
    for (const featCode of this.done) {
      const feat = this.catalog.feature(featCode)
      if (feat) {
        finished.push(feat.idx as FeatureIdx)
      }
    }

    let wantItems: any[] = ['domains']
    if (this.options.want) {
      if (Array.isArray(this.options.want)) {
        wantItems = [...this.options.want]
      } else if (this.options.want === 'browse') {
        wantItems = ['domains']
      } else if (this.options.want === 'price') {
        wantItems = ['domains', 'price']
      } else if (this.options.want === 'explain') {
        wantItems = ['domains', 'why']
      } else if (this.options.want === 'full') {
        wantItems = ['domains', 'price', 'why', 'price_detail']
      }
    }

    let alternativesFor: FeatureIdx[] | undefined
    if (this.options.alternativesFor && this.options.alternativesFor.length > 0) {
      alternativesFor = []
      for (const code of this.options.alternativesFor) {
        const feat = this.catalog.feature(code)
        if (feat) {
          alternativesFor.push(feat.idx as FeatureIdx)
        }
      }
    }

    const leftEmpty = this.options.leftEmpty
      ?.filter((code) => !this.picks.get(code)?.length && !this.cfg?.hidden.has(code))
      .flatMap((code) => {
        const feat = this.catalog.feature(code)
        return feat ? [feat.idx as FeatureIdx] : []
      })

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
        ? { fill_defaults: true, left_empty: leftEmpty }
        : this.options.applyDefaults !== undefined
          ? { apply_defaults: this.options.applyDefaults }
          : {}),
      ...(wantItems.length > 0 ? { want: wantItems } : {}),
      ...(alternativesFor && alternativesFor.length > 0 ? { alternatives_for: alternativesFor } : {}),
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
      const waiter: Waiter = { resolve, reject, signal: options?.signal }
      if (options?.signal) {
        const onAbort = () => {
          const idx = this.waiters.indexOf(waiter)
          if (idx >= 0) {
            this.waiters.splice(idx, 1)
            waiter.cleanup?.()
            reject(new AbortError())
          }
        }
        const cleanup = () => {
          options.signal!.removeEventListener('abort', onAbort)
        }
        waiter.cleanup = cleanup
        options.signal.addEventListener('abort', onAbort)
      }

      this.waiters.push(waiter)
      if (options?.additionalWaiters) {
        this.waiters.push(...options.additionalWaiters)
      }

      this.evaluateOnce(requestSeq, controller, 0).catch((err) => {
        if (requestSeq === this.seq) {
          this.settleAll(null, toOsnovaError(err))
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
      this.settleAll(this.cfg, null)
    } catch (err: unknown) {
      // If this request was superseded by a newer one, drop the error completely (Item 2 & Item 3)
      if (requestSeq !== this.seq) {
        return
      }

      if (err instanceof AbortError) {
        // Only reject if session was destroyed or caller aborted
        if (this.dead) {
          this.settleAll(null, err)
        }
        return
      }

      // Isolate refused inputs (rules 75 & 95) with exact attribution (Item 4)
      if (err instanceof HttpError) {
        if (err.code === 'NUMBER_OUT_OF_RANGE' || err.code === 'NUMBER_OFF_STEP') {
          const match = /^numbers\[(\d+)\]$/.exec(err.field ?? '')
          if (match) {
            const pos = Number(match[1])
            const failedEntry = req.numbers?.[pos]
            if (failedEntry && resendCount < maxResends) {
              const numIdx = failedEntry[0]
              const numCode = this.catalog.numberByIdx(numIdx)?.code
              if (numCode) {
                this.qErr.set(numCode, {
                  code: err.code,
                  message: err.userMessage,
                })
                this.nums.delete(numCode)
                return this.evaluateOnce(requestSeq, controller, resendCount + 1)
              }
            }
          }
        }

        if (err.code === 'TEXT_TOO_LONG' || err.code === 'TEXT_INVALID') {
          const match = /^texts\[(\d+)\]$/.exec(err.field ?? '')
          if (match) {
            const pos = Number(match[1])
            const failedEntry = req.texts?.[pos]
            if (failedEntry && resendCount < maxResends) {
              const txtIdx = failedEntry[0]
              const txtCode = this.catalog.textByIdx(txtIdx)?.code
              if (txtCode) {
                this.qErr.set(txtCode, {
                  code: err.code,
                  message: err.userMessage,
                })
                this.textAns.delete(txtCode)
                return this.evaluateOnce(requestSeq, controller, resendCount + 1)
              }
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
              if (this.dead) this.settleAll(null, rebaseErr)
              return
            }
          }
        }
      }

      // Permanent failure on the latest request: convert to OsnovaError and reject all waiters
      this.settleAll(null, toOsnovaError(err))
      return
    } finally {
      this.flying = Math.max(0, this.flying - 1)
    }
  }

  private rejectAll(waiters: Waiter[], err: unknown): void {
    for (const w of waiters) {
      if (w.cleanup) {
        try {
          w.cleanup()
        } catch {}
      }
      w.reject(err)
    }
  }

  private settleAll(config: Configuration | null, err: any): void {
    const waiters = this.waiters
    this.waiters = []

    for (const w of waiters) {
      if (w.cleanup) {
        try {
          w.cleanup()
        } catch {}
      }
      if (err) {
        w.reject(err)
      } else if (config) {
        w.resolve(config)
      }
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

    for (const w of allWaiters) {
      if (w.cleanup) {
        try {
          w.cleanup()
        } catch {}
      }
      w.reject(abortErr)
    }

    this.subs.clear()
  }
}
