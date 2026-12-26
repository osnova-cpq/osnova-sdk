// A basket of positions: several configurations of one catalog, each with its own quantity, evaluated together by
// `POST /v1/orders/evaluate`. Like the session this is transport and hydration only: every price, every order line and every total is the
// engine's, wrapped as `Money`; nothing is added up or multiplied here.
import type { EvaluateResponse, NumberAnswer, OrdersEvaluateRequest, OrdersEvaluateResponse, RulesetVersion, Selection, TextAnswer } from '@osnova-cpq/api-types'
import type { Catalog } from './catalog'
import { ContractError, InvalidAnswerError } from './errors'
import { hydrateConfiguration, type Configuration } from './hydrate'
import { Money } from './money'
import { Session, type AnswerValue } from './session'
import type { RequestOptions, Transport } from './transport'

export interface BasketOptions {
  region: string
  currency: string
  /** The calendar day (days since 1970-01-01) for catalogs with a date question; one for the whole basket. */
  today?: number
  /** `false` leaves unnamed price and order line names empty (''), for the integration's own text. */
  fallbackNames?: boolean
}

/** One position as the caller added it. */
export interface BasketPosition {
  answers: Record<string, AnswerValue>
  quantity: number
  /** Codes of the multiple-choice features declared final. */
  finished: string[]
}

export interface BasketOrderLine {
  idx: number
  name: string
  amount: Money
}

/** The order section: the engine's lines and totals, or the code (and position) of what stopped it. */
export type BasketOrder =
  | { kind: 'priced'; mode: string; subtotal: Money; /** The amount of each position, in order (the engine's). */ positionAmounts: Money[]; lines: BasketOrderLine[]; total: Money }
  | { kind: 'stopped'; code: string; position?: number }

export interface BasketEvaluation {
  /** `valid` when every position is consistent with the rules. */
  status: string
  /** True when every position is valid and complete; the order section exists only then. */
  complete: boolean
  /** One hydrated configuration per position, in order. */
  positions: Configuration[]
  order?: BasketOrder
}

/** The shape of one position of `POST /v1/quotes` (for a caller that issues quotes on a server with its own credentials). */
export interface QuotePositionInput {
  selections: Selection[]
  quantity: number
  finished?: number[]
  numbers?: NumberAnswer[]
  texts?: TextAnswer[]
}

/** Most positions in a quote (PERF_OPTIMIZATION_V1 step 7). */
const MAX_POSITIONS = 50
const MAX_BYTES = 262144

export class Basket {
  private readonly items: BasketPosition[] = []

  constructor(
    readonly catalog: Catalog,
    private readonly transport: Transport,
    readonly options: BasketOptions,
  ) {}

  get size(): number {
    return this.items.length
  }

  /** The positions, in order (a copy). */
  get positions(): BasketPosition[] {
    return this.items.map((p) => ({ answers: { ...p.answers }, quantity: p.quantity, finished: [...p.finished] }))
  }

  private checkQuantity(quantity: number): void {
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1_000_000_000) {
      throw new InvalidAnswerError('The quantity must be a whole number from 1 to 1,000,000,000.', 'quantity')
    }
  }

  /** Add a configuration (answers by code) with a quantity; returns its index. Answers are checked like a session's. */
  add(answers: Record<string, AnswerValue>, quantity = 1, finished: string[] = []): number {
    if (this.items.length >= MAX_POSITIONS) throw new InvalidAnswerError('A quote has at most 50 positions.', 'positions')
    this.checkQuantity(quantity)
    const probe = this.probe(answers)
    for (const code of finished) {
      if (!probe.catalog.feature(code)) throw new InvalidAnswerError(`Unknown feature code "${code}".`, code)
    }
    this.items.push({ answers: { ...answers }, quantity, finished: [...finished] })
    return this.items.length - 1
  }

  setQuantity(index: number, quantity: number): void {
    this.checkQuantity(quantity)
    const item = this.items[index]
    if (item === undefined) throw new InvalidAnswerError(`There is no position ${index}.`, 'position')
    item.quantity = quantity
  }

  remove(index: number): void {
    if (this.items[index] === undefined) throw new InvalidAnswerError(`There is no position ${index}.`, 'position')
    this.items.splice(index, 1)
  }

  clear(): void {
    this.items.length = 0
  }

  /** A throwaway session: the one place that turns answers by code into selections and answers by index (and refuses a bad answer). */
  private probe(answers: Record<string, AnswerValue>): Session {
    const s = new Session(this.catalog, this.transport, { region: this.options.region, currency: this.options.currency })
    for (const [code, value] of Object.entries(answers)) {
      s.validateAnswer(code, value)
      s.setAnswer(code, value)
    }
    return s
  }

  /** The positions as the quote API takes them (`positions` of `POST /v1/quotes`), by index. */
  toQuotePositions(): QuotePositionInput[] {
    return this.items.map((p) => {
      const r = this.probe(p.answers).toRequest()
      const finished = p.finished.map((c) => this.catalog.feature(c)!.idx)
      return {
        selections: r.selections,
        quantity: p.quantity,
        ...(finished.length > 0 ? { finished: finished as never } : {}),
        ...(r.numbers && r.numbers.length > 0 ? { numbers: r.numbers } : {}),
        ...(r.texts && r.texts.length > 0 ? { texts: r.texts } : {}),
      }
    })
  }

  toRequest(): OrdersEvaluateRequest {
    return {
      v: 1,
      ruleset_version: this.catalog.version as RulesetVersion,
      context: { region: this.options.region, currency: this.options.currency },
      ...(this.options.today !== undefined ? { today: this.options.today } : {}),
      positions: this.toQuotePositions() as OrdersEvaluateRequest['positions'],
      want: ['domains', 'price'],
    }
  }

  /** Hydrate a raw `/v1/orders/evaluate` reply matching `toRequest()` without sending a network request. */
  hydrate(reply: OrdersEvaluateResponse, req: OrdersEvaluateRequest = this.toRequest()): BasketEvaluation {
    if (!reply || !Array.isArray(reply.positions) || reply.positions.length !== this.items.length) {
      throw new ContractError('Invalid orders reply: the positions do not match the request. The engine and this SDK may be out of step.', new TypeError('positions'))
    }
    const currency = this.options.currency
    const money = (n: number): Money => new Money(n, currency, this.catalog.currency(currency).decimals)
    const positions = reply.positions.map((p, i) =>
      hydrateConfiguration(this.catalog, p.reply as EvaluateResponse, req.positions[i]!.selections, this.items[i]!.finished, {}, [], this.options.fallbackNames !== false),
    )
    const out: BasketEvaluation = { status: reply.status, complete: reply.complete, positions }
    const section = reply.order
    if (section) {
      if (typeof section.error === 'string') {
        out.order = { kind: 'stopped', code: section.error, ...(section.position === undefined ? {} : { position: section.position }) }
      } else {
        if (section.subtotal === undefined || section.total === undefined || !Array.isArray(section.lines)) {
          throw new ContractError('Invalid orders reply: the order section is incomplete. The engine and this SDK may be out of step.', new TypeError('order'))
        }
        out.order = {
          kind: 'priced',
          mode: section.mode ?? 'order',
          subtotal: money(section.subtotal),
          positionAmounts: (section.amounts ?? []).map(money),
          lines: section.lines.map(([idx, amount]) => ({ idx, name: this.catalog.orderPrice(idx)?.name ?? (this.options.fallbackNames !== false ? `Order line ${idx}` : ''), amount: money(amount) })),
          total: money(section.total),
        }
      }
    }
    return out
  }

  /** Evaluate every position and the order section in one request; the answer is the engine's, hydrated. */
  async evaluate(options?: Pick<RequestOptions, 'signal'>): Promise<BasketEvaluation> {
    if (this.items.length === 0) throw new InvalidAnswerError('Add a position first.', 'positions')
    const req = this.toRequest()
    const reply = await this.transport.post<OrdersEvaluateResponse>('/v1/orders/evaluate', req, {
      maxBytes: MAX_BYTES,
      ...(options?.signal ? { signal: options.signal } : {}),
    })
    return this.hydrate(reply, req)
  }
}
