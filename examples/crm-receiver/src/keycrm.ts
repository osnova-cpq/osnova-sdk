// SPDX-License-Identifier: Apache-2.0
// quote.issued -> one KeyCRM order (POST https://openapi.keycrm.app/v1/order; docs.keycrm.app/api.yaml, checked 2026-12-11).
// KeyCRM allows about 20 requests a minute per API key: one order is one request, and a 429 is answered 503 so Osnova retries later.
import type { Deps, Env, Lang } from './env';
import { KEYCRM_COMMENTS } from './messages';
import { decimalToMinor, displayAmount, minorToNumber } from './money';
import type { Quote, QuoteLine } from './quote';

export interface KeycrmProduct {
  name: string;
  price: number;
  discount_amount: number;
  quantity: 1;
  properties: Array<{ name: string; value: string }>;
}

export interface KeycrmOrder {
  source_id: number;
  source_uuid: string;
  buyer: { full_name: string };
  manager_comment: string;
  products: KeycrmProduct[];
  discount_amount?: number;
  taxes?: number;
}

const sum = (lines: QuoteLine[], key: 'list_minor' | 'discount_minor'): number => lines.reduce((acc, l) => acc + l[key], 0);

/** The VAT that the line amounts already hold, or null when it is added on top of them (or there is none). */
export const vatInside = (quote: Quote): number | null => (quote.totals.prices_include_vat ? quote.totals.vat_minor : null);

/**
 * The canonical quote as a KeyCRM order. The source_uuid is the quote number, so a revision (a new quote naming the old one) is a new
 * record. Each position is one non-catalogue line (no sku) with its answers as `properties`; the order's own lines (delivery,
 * installation) are separate lines so the CRM never discounts them; every discount is a fixed amount; the tax is the order's. When the
 * prices include VAT (`totals.prices_include_vat`) the lines already hold it, so no `taxes` is sent (KeyCRM would count the VAT twice)
 * and the comment names it instead. There is no `purchased_price`: cost and margin never leave Osnova (rule 43). Amounts are copied from the quote and only converted.
 */
export function buildKeycrmOrder(quote: Quote, env: Pick<Env, 'KEYCRM_SOURCE_ID' | 'ADMIN_UI_URL'>, lang: Lang): KeycrmOrder {
  const c = quote.currency;
  const text = KEYCRM_COMMENTS[lang];
  const products: KeycrmProduct[] = quote.positions.map((p) => ({
    name: p.label ?? p.catalog_name,
    price: minorToNumber(sum(p.lines, 'list_minor'), c),
    discount_amount: minorToNumber(sum(p.lines, 'discount_minor'), c),
    quantity: 1,
    properties: [
      ...p.properties.map((x) => ({ name: x.name, value: x.unit ? `${x.value} ${x.unit}` : x.value })),
      { name: text.quantity, value: String(p.quantity) },
    ],
  }));
  for (const line of quote.order_lines) {
    products.push({ name: line.name, price: minorToNumber(line.list_minor, c), discount_amount: minorToNumber(line.discount_minor, c), quantity: 1, properties: [] });
  }
  const note = [
    `${text.quote} ${quote.number}${quote.replaces ? ` (${text.revises} ${quote.replaces})` : ''}, ${text.validUntil} ${quote.valid_until}`,
    vatInside(quote) === null ? null : `${text.vatIncluded}: ${displayAmount(vatInside(quote)!, c)}`,
    quote.customer.address ? `${text.address}: ${quote.customer.address}` : null,
    env.ADMIN_UI_URL ? `${text.link}: ${env.ADMIN_UI_URL.replace(/\/+$/, '')}/quotes` : null,
  ].filter((x): x is string => x !== null);
  return {
    source_id: Number(env.KEYCRM_SOURCE_ID),
    source_uuid: quote.number,
    buyer: { full_name: quote.customer.name },
    manager_comment: note.join('\n'),
    products,
    ...(quote.totals.order_discount_minor > 0 ? { discount_amount: minorToNumber(quote.totals.order_discount_minor, c) } : {}),
    ...(quote.totals.vat_minor !== null && vatInside(quote) === null ? { taxes: minorToNumber(quote.totals.vat_minor, c) } : {}),
  };
}

export class RetryLater extends Error {
  constructor(message: string, readonly retryAfterSecs: number) {
    super(message);
  }
}

/** Writes the order, then compares KeyCRM's own total with the quote's and logs a mismatch. Returns KeyCRM's order id. */
export async function pushOrder(quote: Quote, env: Env, deps: Deps, lang: Lang): Promise<number> {
  const order = buildKeycrmOrder(quote, env, lang);
  const response = await deps.fetch(`${(env.KEYCRM_API_URL ?? 'https://openapi.keycrm.app/v1').replace(/\/+$/, '')}/order`, {
    method: 'POST',
    headers: { authorization: `Bearer ${env.KEYCRM_API_KEY}`, accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify(order),
  });
  if (response.status === 429) throw new RetryLater('keycrm rate limit', Number(response.headers.get('retry-after') ?? 60) || 60);
  if (!response.ok) throw new Error(`keycrm answered ${response.status}`);
  const created = (await response.json()) as { id?: unknown; grand_total?: unknown };
  if (typeof created.id !== 'number') throw new Error('keycrm answered an order without an id');

  const ours = quote.totals.gross_minor ?? quote.totals.net_minor;
  if (typeof created.grand_total === 'number' || typeof created.grand_total === 'string') {
    const theirs = decimalToMinor(created.grand_total, quote.currency);
    if (theirs !== ours) {
      // KeyCRM may leave the tax out of grand_total (its documentation does not say): that is told apart from a real mismatch
      const net = quote.totals.net_minor;
      console.warn(JSON.stringify({ event: theirs === net && quote.totals.vat_minor !== null && vatInside(quote) === null ? 'keycrm_total_excludes_tax' : 'keycrm_total_mismatch', quote: quote.number, order: created.id, ours_minor: ours, keycrm_minor: theirs, currency: quote.currency }));
    }
  }
  return created.id;
}
