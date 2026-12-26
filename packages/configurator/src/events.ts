// The events of <osnova-configurator>, typed. All bubble and cross the shadow boundary (`composed`), so a listener on the page, on a
// parent element or on `document` hears them. Details carry values the engine produced; none carries a secret.
import type { Configuration } from '@osnova-cpq/client'

export interface OsnovaChangeDetail {
  /** The newest configuration the engine confirmed (hydrated by the client SDK). */
  configuration: Configuration
  complete: boolean
  /** The address of this configuration as a query string (`@osnova-cpq/client/link`): feed it to the `link` attribute to reopen it. */
  link: string
}

export interface OsnovaCompleteDetail {
  configuration: Configuration
  link: string
  /** The engine's total, formatted for the buyer's language; null when the engine sent no price. */
  total: { currency: string; minor: string; formatted: string } | null
}

export interface OsnovaQuoteRequestedDetail {
  /** The id the quote Worker gave the request; it shows in the seller's requests list. */
  id: string
}

export interface OsnovaBasketChangeDetail {
  /** How many positions the basket holds. */
  size: number
  /** The positions in order: the name the buyer gave (or '') and the quantity. */
  positions: { label: string; quantity: number }[]
  /** The engine's order total once it has answered for the current positions; null while it is pending, when the basket is empty or when the engine gave none. */
  total: { currency: string; minor: string; formatted: string } | null
}

export interface OsnovaErrorDetail {
  /** A public error code (see the error reference); `INVALID_CONFIGURATION` and the like never appear: only wire and setup codes. */
  code: string
  /** The plain sentence and next step the buyer sees, in the element's language. */
  message: string
  /** Repeating the same action can help. */
  retryable: boolean
  /** HTTP status when the failure came from a service reply, else 0. */
  status: number
  /** The `x-request-id` of the service reply that failed, for support: it leads to the service's log lines. Absent when no reply failed. */
  requestId?: string
  /** Where it happened. */
  during: 'setup' | 'load' | 'evaluate' | 'quote' | 'drawing' | 'visuals'
}

export interface OsnovaExchangeDetail {
  /** The JSON body sent to `/v1/evaluate` (never any key, token or header). */
  request: Record<string, unknown>
  /** The parsed JSON reply when HTTP 2xx, else null. */
  reply: unknown | null
  /** HTTP status code (0 on network error). */
  status: number
  /** Public error code when the reply failed, else null. */
  error: string | null
  /** The `x-request-id` header from the service reply, or null. */
  requestId: string | null
  /** Round-trip duration in milliseconds. */
  durationMs: number
}

export interface OsnovaDownloadDetail {
  /** Suggested file name (sanitized). */
  filename: string
  /** MIME type of the blob (e.g. `image/svg+xml`, `image/png`, `image/jpeg`). */
  mimeType: string
  /** Verified file bytes to save or pass to a native host bridge. */
  blob: Blob
}

export interface OsnovaEventMap {
  'osnova-change': CustomEvent<OsnovaChangeDetail>
  'osnova-complete': CustomEvent<OsnovaCompleteDetail>
  'osnova-quote-requested': CustomEvent<OsnovaQuoteRequestedDetail>
  'osnova-basket-change': CustomEvent<OsnovaBasketChangeDetail>
  'osnova-error': CustomEvent<OsnovaErrorDetail>
  'osnova-exchange': CustomEvent<OsnovaExchangeDetail>
  'osnova-download': CustomEvent<OsnovaDownloadDetail>
}

declare global {
  interface HTMLElementEventMap extends OsnovaEventMap {}
}
