// "Request a quote" (rule 279): the anonymous buyer request of @osnova-cpq/client/quote-request. The page sends the choices the
// engine settled (the buyer's, the defaults it applied, the options it fixed); the quote Worker re-evaluates them in the solver and
// refuses anything not valid and complete. Nothing here prices or validates (rules 2, 56).
import type { Catalog, Configuration, Session } from '@osnova-cpq/client'
import { QuoteRequestError, requestQuote, type QuoteRequestPayload } from '@osnova-cpq/client/quote-request'
import { settledParts } from './settled'
import type { Lang } from './strings'

export interface Buyer {
  name: string
  phone: string
  email: string
  comment: string
  quantity: string
}

export interface BuyerProblems {
  name?: true
  contact?: true
  quantity?: true
  comment?: true
}

/** Format hygiene only: a name, one way to be reached, a whole quantity in the engine's published range. */
export function checkBuyer(b: Buyer): { problems: BuyerProblems; quantity: number } {
  const problems: BuyerProblems = {}
  if (!b.name.trim()) problems.name = true
  if (!b.phone.trim() && !b.email.trim()) problems.contact = true
  const q = b.quantity.trim()
  const quantity = /^\d{1,10}$/.test(q) && Number(q) >= 1 && Number(q) <= 1_000_000_000 ? Number(q) : 1
  if (quantity !== Number(q)) problems.quantity = true
  if (b.comment.length > 2000) problems.comment = true
  return { problems, quantity }
}

export { positionsBody, settledSelections } from './settled'

export function quoteBody(catalogId: string, catalog: Catalog, session: Session, config: Configuration, buyer: Buyer, quantity: number): QuoteRequestPayload {
  const req = session.toRequest()
  const p = settledParts(catalog, req, config)
  const phone = buyer.phone.trim()
  const email = buyer.email.trim()
  const comment = buyer.comment.trim()
  return {
    catalog_id: catalogId,
    ruleset_version: catalog.version,
    request: {
      context: { region: req.context.region, currency: req.context.currency },
      selections: p.selections,
      quantity,
      ...(p.finished.length ? { finished: p.finished } : {}),
      ...(p.numbers.length ? { numbers: p.numbers } : {}),
      ...(p.texts.length ? { texts: p.texts } : {}),
      ...(req.today !== undefined ? { today: req.today } : {}),
    },
    buyer: { name: buyer.name.trim(), ...(phone ? { phone } : {}), ...(email ? { email } : {}) },
    ...(comment ? { comment } : {}),
  }
}

/** One send as it was: its body and the retry key that went with it. */
export interface Sent {
  body: string
  key: string
}

/** The same body keeps its key, so a second press after a lost reply stores one request; an edited one gets a new key. */
export function retryFor(body: QuoteRequestPayload, last: Sent | null): Sent {
  const text = JSON.stringify(body)
  if (last?.body === text) return last
  // `randomUUID` exists only on a secure page; the element may be embedded on a plain-http one
  const key = globalThis.crypto.randomUUID?.() ?? Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
  return { body: text, key }
}

export type SendResult = { ok: true; id: string } | { ok: false; code: string; status: number; retryable: boolean; message: string; position?: number; requestId?: string | undefined }

export async function sendQuoteRequest(
  body: QuoteRequestPayload,
  o: { quoteApiUrl: string; apiKey: string; lang: Lang; fetch?: typeof fetch; idempotencyKey?: string; errorSentence: (code: string) => string },
): Promise<SendResult> {
  try {
    const reply = await requestQuote(body, { quoteApiUrl: o.quoteApiUrl, apiKey: o.apiKey, language: o.lang, ...(o.fetch ? { fetch: o.fetch } : {}), ...(o.idempotencyKey ? { idempotencyKey: o.idempotencyKey } : {}) })
    return { ok: true, id: reply.id }
  } catch (e) {
    const refusal = e instanceof QuoteRequestError ? e : null
    const code = refusal ? refusal.code : (e as { code?: string })?.code === 'NETWORK' ? 'NETWORK' : 'INTERNAL'
    const status = refusal?.status ?? 0
    const position = refusal?.position
    return { ok: false, code, status, requestId: refusal?.requestId, retryable: code === 'NETWORK' || status >= 500 || status === 429, message: o.errorSentence(code), ...(position === undefined ? {} : { position }) }
  }
}
