// SPDX-License-Identifier: Apache-2.0
import type { Quote as ApiQuote } from '@osnova-cpq/api-types';
import type { Deps, Env } from './env';

/**
 * The canonical Quote JSON of GET /v1/quotes/{id}, as `@osnova-cpq/api-types` describes it. `totals.prices_include_vat` (the
 * catalog prices include VAT: line amounts add up to `gross_minor`, so a CRM must not add the VAT again) is newer than
 * api-types 1.0.0, which package.json still allows, so it is declared here too.
 */
export type Quote = ApiQuote & { totals: { prices_include_vat?: boolean } };
export type QuoteLine = ApiQuote['positions'][number]['lines'][number] | ApiQuote['order_lines'][number];

/** Reads the quote's canonical JSON with the deployer's own secret key; the key is sent to your Osnova quote service only. */
export async function readQuote(env: Env, deps: Deps, quoteId: string): Promise<Quote> {
  const response = await deps.fetch(`${env.QUOTE_API_URL.replace(/\/+$/, '')}/v1/quotes/${encodeURIComponent(quoteId)}`, {
    headers: { authorization: `Bearer ${env.OSNOVA_SECRET_KEY}`, accept: 'application/json' },
  });
  if (!response.ok) throw new Error(`quote service answered ${response.status}`);
  const quote = (await response.json()) as Partial<Quote> | null;
  if (!quote || typeof quote.number !== 'string' || !Array.isArray(quote.positions) || !Array.isArray(quote.order_lines) || !quote.totals || !quote.customer) {
    throw new Error('the quote service answered something that is not a canonical quote');
  }
  return quote as Quote;
}
