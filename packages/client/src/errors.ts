// Typed error hierarchy for the Osnova CPQ client SDK.
import { errorInfo, messageFor } from './messages'

export class OsnovaError extends Error {
  readonly code: string
  readonly field?: string | undefined
  readonly userMessage: string
  /** Repeating the same request can help (`errorInfo`, generated from the error reference). */
  readonly retryable: boolean
  /** Path of the code's row on the documentation site (`errorInfo`). */
  readonly docs: string

  constructor(code: string, userMessage?: string, field?: string) {
    const msg = userMessage ?? messageFor(code).sentence
    super(msg)
    this.name = 'OsnovaError'
    this.code = code
    this.field = field
    this.userMessage = msg
    const info = errorInfo(code)
    this.retryable = info.retryable
    this.docs = info.docs
  }
}

export class HttpError extends OsnovaError {
  readonly status: number
  /** The `x-request-id` of the reply. Give it to support: it leads to the service's log lines. */
  readonly requestId?: string | undefined

  constructor(status: number, code: string, userMessage?: string, field?: string, requestId?: string) {
    super(code, userMessage, field)
    this.name = 'HttpError'
    this.status = status
    this.requestId = requestId
  }
}

export class NetworkError extends OsnovaError {
  constructor(message: string, cause?: unknown) {
    super('NETWORK')
    this.name = 'NetworkError'
    this.cause = cause ?? message
  }
}

export class ContractError extends OsnovaError {
  readonly issues: string[]

  constructor(issuesOrMessage: string[] | string, cause?: unknown) {
    const issues = Array.isArray(issuesOrMessage) ? issuesOrMessage : [issuesOrMessage]
    const msg = typeof issuesOrMessage === 'string'
      ? issuesOrMessage
      : `Contract violation: ${issues.join(', ')}. The engine and this SDK may be out of step.`
    super('CONTRACT_VIOLATION', msg)
    this.name = 'ContractError'
    this.issues = issues
    if (cause !== undefined) {
      this.cause = cause
    }
  }
}

export class AbortError extends OsnovaError {
  constructor() {
    super('ABORTED')
    this.name = 'AbortError'
  }
}

export class RequestTooLargeError extends OsnovaError {
  readonly bytes: number
  readonly limit: number

  constructor(bytes: number, limit: number) {
    super('REQUEST_TOO_LARGE')
    this.name = 'RequestTooLargeError'
    this.bytes = bytes
    this.limit = limit
  }
}

/** A reply names an index the catalog does not have. */
export function outOfStep(unknown: string, missing: string): never {
  throw new ContractError(
    `Unknown ${unknown}: the engine and this SDK may be out of step.`,
    new RangeError(`${missing} not found in catalog`),
  )
}

export class CurrencyMismatchError extends OsnovaError {
  constructor(c1: string, c2: string) {
    super('CURRENCY_MISMATCH', `Cannot compare Money with different currencies: ${c1} and ${c2}`)
    this.name = 'CurrencyMismatchError'
  }
}

export class InvalidMoneyError extends OsnovaError {
  constructor(message: string) {
    super('INVALID_MONEY', message)
    this.name = 'InvalidMoneyError'
  }
}

export class InvalidAnswerError extends OsnovaError {
  constructor(message: string, field?: string) {
    super('INVALID_ANSWER', message, field)
    this.name = 'InvalidAnswerError'
  }
}
