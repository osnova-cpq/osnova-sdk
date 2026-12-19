// "Request a quote" (rule 279): the anonymous buyer request of @osnova-cpq/client/quote-request. The page sends the choices the
// engine settled (the buyer's, the defaults it applied, the options it fixed); the quote Worker re-evaluates them in the solver and
// refuses anything not valid and complete. Nothing here prices or validates (rules 2, 56).
import type { Catalog, Configuration, Session } from '@osnova-cpq/client'
import { QuoteRequestError, requestQuote, type QuoteRequestPayload } from '@osnova-cpq/client/quote-request'
import { settledParts } from './settled'
import { errorSentence, type Lang } from './strings'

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

export type SendResult = { ok: true; id: string } | { ok: false; code: string; status: number; retryable: boolean; message: string; position?: number }

export async function sendQuoteRequest(
  body: QuoteRequestPayload,
  o: { quoteApiUrl: string; apiKey: string; lang: Lang; fetch?: typeof fetch },
): Promise<SendResult> {
  try {
    const reply = await requestQuote(body, { quoteApiUrl: o.quoteApiUrl, apiKey: o.apiKey, language: o.lang, ...(o.fetch ? { fetch: o.fetch } : {}) })
    return { ok: true, id: reply.id }
  } catch (e) {
    const code = e instanceof QuoteRequestError ? e.code : (e as { code?: string })?.code === 'NETWORK' ? 'NETWORK' : 'INTERNAL'
    const status = e instanceof QuoteRequestError ? e.status : 0
    const position = e instanceof QuoteRequestError ? e.position : undefined
    return { ok: false, code, status, retryable: code === 'NETWORK' || status >= 500 || status === 429, message: errorSentence(code, o.lang), ...(position === undefined ? {} : { position }) }
  }
}
