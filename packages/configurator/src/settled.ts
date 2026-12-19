// The choices the engine settled for a complete configuration (rule 279): the buyer's, the defaults applied, the chosen members of
// sets and the one remaining option, plus the numbers and texts that were not refused or hidden. Shared by the single quote request
// (quote.ts) and the basket (basket.ts, a separate file): type imports only, so the basket file takes none of the client with it.
import type { Catalog, Configuration } from '@osnova-cpq/client'
import type { QuoteRequestPayload, QuoteRequestPositionPayload } from '@osnova-cpq/client/quote-request'

export interface SettledParts {
  selections: [number, number][]
  finished: number[]
  numbers: [number, number][]
  texts: [number, string][]
}

/** The options the reply makes certain: the buyer's, the defaults applied, the chosen members of sets and the one remaining option. */
export function settledSelections(catalog: Catalog, config: Configuration, requested: [number, number][]): [number, number][] {
  const out = new Map<number, [number, number]>()
  const add = (o: number) => {
    const f = catalog.featureForOptionIdx(o)
    if (f) out.set(o, [f.idx, o])
  }
  for (const [, o] of requested) add(o)
  const raw = config.raw
  if (raw.status === 'valid') {
    for (const [, o] of raw.defaults_applied ?? []) add(o)
    for (const [, opts] of raw.chosen ?? []) opts.forEach(add)
    for (const [fi, opts] of raw.domains ?? []) {
      const kind = catalog.featureByIdx(fi)?.kind
      if (kind !== 'multi_choice' && opts.length === 1 && opts[0] !== undefined) add(opts[0])
    }
  }
  return [...out.values()].sort((a, b) => a[0] - b[0] || a[1] - b[1])
}

/** `req` is the session's request (`session.toRequest()`); a refused or hidden answer never goes out. */
export function settledParts(catalog: Catalog, req: { selections: unknown; numbers?: unknown; texts?: unknown; finished?: unknown }, config: Configuration): SettledParts {
  const refusedNumbers = new Set(Object.values(config.numbers).filter((n) => n.error).map((n) => catalog.number(n.code)?.idx))
  const hiddenTexts = new Set<number>(config.raw.status === 'valid' ? (config.raw.hidden?.texts ?? []) : [])
  const refusedTexts = new Set(Object.values(config.texts).filter((t) => t.error).map((t) => catalog.text(t.code)?.idx))
  const numbers = ((req.numbers ?? []) as [number, number][]).filter(([i]) => !refusedNumbers.has(i))
  const texts = ((req.texts ?? []) as [number, string][]).filter(([i, v]) => !hiddenTexts.has(i) && !refusedTexts.has(i) && v.replace(/^[ \n]+|[ \n]+$/g, '') !== '')
  return {
    selections: settledSelections(catalog, config, req.selections as [number, number][]),
    finished: [...((req.finished ?? []) as number[])].sort((a, b) => a - b),
    numbers: numbers.sort((a, b) => a[0] - b[0]),
    texts: texts.sort((a, b) => a[0] - b[0]),
  }
}

/** The request of a basket: one quote request with a `positions` list (each already settled by the engine), one context for all. */
export function positionsBody(catalogId: string, catalog: Catalog, ctx: { region: string; currency: string; today?: number | undefined }, positions: QuoteRequestPositionPayload[], buyer: { name: string; phone: string; email: string; comment: string }): QuoteRequestPayload {
  const phone = buyer.phone.trim()
  const email = buyer.email.trim()
  const comment = buyer.comment.trim()
  return {
    catalog_id: catalogId,
    ruleset_version: catalog.version,
    request: { context: { region: ctx.region, currency: ctx.currency }, ...(ctx.today !== undefined ? { today: ctx.today } : {}) },
    positions,
    buyer: { name: buyer.name.trim(), ...(phone ? { phone } : {}), ...(email ? { email } : {}) },
    ...(comment ? { comment } : {}),
  }
}
