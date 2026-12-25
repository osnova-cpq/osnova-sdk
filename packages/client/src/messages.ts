// Plain sentences and next steps for all public error codes (rules 18 and 58), and whether repeating can help with a link to
// the code's row of the error reference (errorInfo, generated from docs/public/reference/errors.md like the MCP server's).
import { ERROR_DICTIONARY } from './generated/error-dictionary'

export interface Message {
  sentence: string
  next: string
}

const again = 'Try again in a moment. Nothing was issued.'

export const MESSAGES: Record<string, Message> = {
  // Transport & Network
  NETWORK: { sentence: 'Could not reach the server.', next: 'Check your connection and try again.' },
  CONTRACT_VIOLATION: { sentence: 'The response from the service was not understood.', next: 'Reload the page.' },
  ABORTED: { sentence: 'The operation was canceled.', next: 'Try again.' },

  // Evaluation service errors
  MALFORMED_REQUEST: { sentence: 'The request was not understood.', next: 'Reload the page and try again.' },
  UNSUPPORTED_VERSION: { sentence: 'This page is out of date for the pricing service.', next: 'Reload the page.' },
  REQUEST_TOO_LARGE: { sentence: 'That configuration is too large to price.', next: 'Remove some choices.' },
  INDEX_OUT_OF_RANGE: { sentence: 'These choices do not match the published catalog.', next: 'Reload the page.' },
  QUANTITY_OUT_OF_RANGE: { sentence: 'The quantity must be a whole number from 1 to 1,000,000,000.', next: 'Change the quantity.' },
  NUMBER_OUT_OF_RANGE: { sentence: 'That number is outside what this question allows.', next: 'Change the number.' },
  NUMBER_OFF_STEP: { sentence: 'That number is not one of the allowed steps.', next: 'Change the number.' },
  TODAY_REQUIRED: { sentence: 'The page could not tell which day it is.', next: 'Reload the page and try again.' },
  TODAY_INVALID: { sentence: 'Your device clock is not close to the date the service sees.', next: 'Correct the date on your device and try again.' },
  TEXT_INVALID: { sentence: 'That text is not accepted for this question (letters (Latin or Cyrillic), digits and basic punctuation only).', next: 'Change the text.' },
  TEXT_TOO_LONG: { sentence: 'That text is longer than this question allows.', next: 'Shorten the text.' },
  ALTERNATIVES_INVALID: { sentence: 'These choices do not match the published catalog.', next: 'Reload the page.' },
  DUPLICATE_SELECTION: { sentence: 'These choices do not match the published catalog.', next: 'Reload the page.' },
  UNKNOWN_CONTEXT: { sentence: 'This catalog does not support that region or currency.', next: 'Choose another currency.' },
  UNKNOWN_RULESET: { sentence: 'This version of the catalog is no longer available.', next: 'Open the catalog again.' },
  NO_CURRENT_VERSION: { sentence: 'This catalog has not been published yet.', next: 'Come back later.' },
  NO_PRICE_FOR_CONTEXT: { sentence: 'Some part of this configuration has no price in that currency.', next: 'Choose another currency.' },
  RULESET_CORRUPT: { sentence: 'This catalog version cannot be used.', next: 'Tell the catalog owner.' },
  BUDGET_EXCEEDED: { sentence: 'That configuration is too complex to check.', next: 'Remove some choices.' },
  RESPONSE_TOO_LARGE: { sentence: 'That configuration is too large to show.', next: 'Remove some choices.' },
  INTERNAL: { sentence: 'Something went wrong on our side.', next: again },
  KEY_REQUIRED: { sentence: 'An API key is required to use this catalog.', next: 'Provide a valid API key and try again.' },
  KEY_INVALID: { sentence: 'The API key is not valid.', next: 'Check the API key and try again.' },
  KEY_REVOKED: { sentence: 'This API key has been revoked.', next: 'Replace it with an active API key.' },
  KEY_EXPIRED: { sentence: 'This API key has expired.', next: 'Create a new API key and try again.' },
  KEY_KIND_NOT_ALLOWED: { sentence: 'This API key cannot be used for this request.', next: 'Use a key with the right permissions.' },
  RATE_LIMITED: { sentence: 'Too many requests right now.', next: 'Wait a moment and try again.' },
  ACCESS_UNAVAILABLE: { sentence: 'Access verification is temporarily unavailable.', next: again },

  // Quote service errors
  UNAUTHENTICATED: { sentence: 'You need to sign in to request a quote.', next: 'Sign in; your choices are kept.' },
  FORBIDDEN: { sentence: 'Your account cannot request quotes for this catalog.', next: 'Ask an administrator for access.' },
  NOT_FOUND: { sentence: 'This quote or catalog could not be found.', next: 'Go back to the catalog.' },
  PAYLOAD_TOO_LARGE: { sentence: 'This quote is too large to issue.', next: 'Remove some choices.' },
  CONFIGURATION_NOT_QUOTABLE: { sentence: 'The configuration is not complete or not valid.', next: 'Fix the highlighted items.' },
  ISSUER_DETAILS_MISSING: { sentence: 'The company details for quotes are not set up yet.', next: 'Tell an administrator.' },
  LIMIT_EXCEEDED: { sentence: 'This quote is too large to issue.', next: 'Remove some choices.' },
  TEXT_NOT_SUPPORTED: { sentence: 'The customer name or address contains characters a quote cannot show.', next: 'Use plain letters and digits.' },
  ISSUE_CONFLICT: { sentence: 'Another quote was issued at the same moment.', next: 'Try again.' },
  IDEMPOTENCY_KEY_REUSED: { sentence: 'That retry key was already used for a different quote request.', next: 'Use a new key for a new request.' },
  APPROVAL_NOT_NEEDED: { sentence: 'This quote is within policy; no approval is needed.', next: 'Request the quote.' },
  APPROVAL_REQUIRED: { sentence: 'This quote needs approval first.', next: 'Ask for approval.' },
  APPROVAL_MISMATCH: { sentence: 'The approval was for a different quote.', next: 'Ask for a new approval.' },
  APPROVAL_EXPIRED: { sentence: 'The approval has expired.', next: 'Ask for a new approval.' },
  APPROVAL_USED: { sentence: 'This approval was already used for a quote.', next: 'Ask for a new approval.' },
  PRICES_OUT_OF_DATE: { sentence: 'These prices are out of date.', next: 'Reload the page and check the price again.' },
  DISCOUNT_ABOVE_HARD_LIMIT: { sentence: 'A discount is above what is allowed for that item.', next: 'Lower the discount.' },
  DISCOUNT_INVALID: { sentence: 'A discount is not valid.', next: 'Check the discounts.' },
  ORDER_DISCOUNT_TOO_LARGE: { sentence: 'The order discount is larger than the order.', next: 'Lower the discount.' },
  PRICE_TAX_MIXED: { sentence: 'Some of these prices include VAT and others do not.', next: 'Ask for separate quotes.' },
  REASON_REQUIRED: { sentence: 'Please tell the approver why this exception is needed.', next: 'Enter a reason.' },
  RETAIL_INVALID: { sentence: 'That retail price cannot be quoted: keep it between 95% below and 1,000% above its basis, above zero.', next: 'Change the retail markup or discount.' },
  VISUAL_UNAVAILABLE: { sentence: 'A picture needed for the quote is temporarily unavailable.', next: again },
  STORAGE_UNAVAILABLE: { sentence: 'The quote could not be stored just now.', next: again },
  SERVICE_UNAVAILABLE: { sentence: 'The quote service is temporarily unavailable.', next: again },
  QUOTE_ERASED: { sentence: 'The buyer data of this quote was erased, so it takes no link and no revision.', next: 'Issue a new quote if one is needed.' },
}

export function messageFor(code: string): Message {
  return MESSAGES[code] ?? { sentence: 'Something went wrong.', next: again }
}

export interface ErrorInfo {
  /** Repeating the same request can help (at once, after `Retry-After`, or later); false: the request must change. */
  retryable: boolean
  /** Path of the code's row on the documentation site, e.g. `/docs/reference/errors#err-quote-ISSUE_CONFLICT`. */
  docs: string
}

const ERRORS_PAGE = '/docs/reference/errors'

/**
 * `retryable` and `docs` for an error code, from the same dictionary the MCP server uses (roadmap step 3.6). Codes the
 * SDK raises itself (`NETWORK`, `ABORTED`, `CONTRACT_VIOLATION`, `INVALID_ANSWER`, ...) and unknown codes link to the
 * error reference page; of those only `NETWORK` is retryable.
 */
export function errorInfo(code: string): ErrorInfo {
  const row = ERROR_DICTIONARY[code]
  if (row) return { retryable: row[0] === 1, docs: `${ERRORS_PAGE}#err-${row[1]}-${code}` }
  return { retryable: code === 'NETWORK', docs: ERRORS_PAGE }
}
