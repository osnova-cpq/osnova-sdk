import { describe, expect, it } from 'vitest'
import errorSchema from '../../../api-types/schemas/error-response.schema.json' with { type: 'json' }
import quoteErrorSchema from '../../../api-types/schemas/quote-error.schema.json' with { type: 'json' }
import {
  AbortError,
  ContractError,
  HttpError,
  NetworkError,
  OsnovaError,
  RequestTooLargeError,
} from '../../src/errors'
import { errorInfo, messageFor, MESSAGES } from '../../src/messages'
import { ERROR_DICTIONARY } from '../../src/generated/error-dictionary'

describe('error hierarchy and messages (T008)', () => {
  it('instantiates OsnovaError and subclasses', () => {
    const err = new OsnovaError('NUMBER_OUT_OF_RANGE', 'That number is outside what this question allows.', 'numbers[0]')
    expect(err).toBeInstanceOf(Error)
    expect(err).toBeInstanceOf(OsnovaError)
    expect(err.code).toBe('NUMBER_OUT_OF_RANGE')
    expect(err.userMessage).toBe('That number is outside what this question allows.')
    expect(err.field).toBe('numbers[0]')

    const httpErr = new HttpError(400, 'MALFORMED_REQUEST', 'The request was not understood.')
    expect(httpErr).toBeInstanceOf(OsnovaError)
    expect(httpErr.status).toBe(400)

    const netErr = new NetworkError('Failed to fetch')
    expect(netErr).toBeInstanceOf(OsnovaError)
    expect(netErr.code).toBe('NETWORK')

    const contractErr = new ContractError(['missing feature_idx', 'extra property'])
    expect(contractErr).toBeInstanceOf(OsnovaError)
    expect(contractErr.code).toBe('CONTRACT_VIOLATION')
    expect(contractErr.issues).toHaveLength(2)

    const abortErr = new AbortError()
    expect(abortErr).toBeInstanceOf(OsnovaError)
    expect(abortErr.name).toBe('AbortError')

    const reqTooLargeErr = new RequestTooLargeError(20000, 16384)
    expect(reqTooLargeErr).toBeInstanceOf(OsnovaError)
    expect(reqTooLargeErr.code).toBe('REQUEST_TOO_LARGE')
  })

  it('covers every error code from api-types schemas with a plain sentence and next step', () => {
    // 1. Evaluate error codes
    const evaluateCodes = errorSchema.properties.error['x-known-values']
    for (const code of evaluateCodes) {
      const msg = messageFor(code)
      expect(msg, `Missing message for evaluate error code ${code}`).toBeDefined()
      expect(msg.sentence.length).toBeGreaterThan(0)
      expect(msg.next.length).toBeGreaterThan(0)
    }

    // 2. Quote error codes
    const quoteCodes = quoteErrorSchema.$defs.QuoteErrorCode['x-known-values']
    for (const code of quoteCodes) {
      const msg = messageFor(code)
      expect(msg, `Missing message for quote error code ${code}`).toBeDefined()
      expect(msg.sentence.length).toBeGreaterThan(0)
      expect(msg.next.length).toBeGreaterThan(0)
    }
  })

  it('never leaks server internals or raw database traces', () => {
    for (const [code, msg] of Object.entries(MESSAGES)) {
      expect(msg.sentence).not.toMatch(/postgres|select|insert|update|sql|nullpointer|stack/i)
      expect(msg.next).not.toMatch(/postgres|select|insert|update|sql|nullpointer|stack/i)
    }
  })

  it('covers every code the SDK has a sentence for, and says a wait helps only where the page says so', () => {
    const own = new Set(['NETWORK', 'CONTRACT_VIOLATION', 'ABORTED'])
    for (const code of Object.keys(MESSAGES)) {
      if (own.has(code)) continue
      expect(ERROR_DICTIONARY[code], `${code} is not on docs/public/reference/errors.md`).toBeDefined()
    }
    expect(errorInfo('RATE_LIMITED').retryable).toBe(true)
    expect(errorInfo('ISSUE_CONFLICT').retryable).toBe(true)
    expect(errorInfo('STORAGE_UNAVAILABLE').retryable).toBe(true)
    expect(errorInfo('MALFORMED_REQUEST').retryable).toBe(false)
    expect(errorInfo('APPROVAL_REQUIRED').retryable).toBe(false)
    expect(errorInfo('ISSUE_CONFLICT').docs).toBe('/docs/reference/errors#err-quote-ISSUE_CONFLICT')
    // the SDK's own codes and unknown codes link to the page; only a network failure is worth repeating
    expect(new NetworkError('x').retryable).toBe(true)
    expect(new AbortError().retryable).toBe(false)
    expect(new ContractError('x').docs).toBe('/docs/reference/errors')
    expect(errorInfo('SOMETHING_NEW')).toEqual({ retryable: false, docs: '/docs/reference/errors' })
  })
})
