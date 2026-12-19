// SPDX-License-Identifier: Apache-2.0
import type { Deps, Env } from './env';

export interface QuoteProperty { kind: string; name: string; value: string; unit?: string | null }
export interface QuoteLine { name: string; list_minor: number; discount_bps?: number; discount_minor: number; net_minor: number }
export interface QuotePosition {
  index: number;
  catalog_name: string;
  label: string | null;
  quantity: number;
  properties: QuoteProperty[];
  lines: QuoteLine[];
  total_minor: number;
}
/** The members of the canonical Quote JSON (GET /v1/quotes/{id}, quote.schema.json) this receiver reads. */
export interface Quote {
  id: string;
  number: string;
  environment?: string;
  currency: string;
  customer: { name: string; address: string | null };
  replaces: string | null;
  valid_until: string;
  positions: QuotePosition[];
  order_lines: QuoteLine[];
  totals: { currency: string; net_minor: number; order_discount_minor: number; vat_minor: number | null; gross_minor: number | null };
}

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
