// SPDX-License-Identifier: Apache-2.0
// quote.issued -> one SalesDrive order (POST <SALESDRIVE_API_URL>, X-Api-Key header).
// A 429 is answered 503 with Retry-After so Osnova retries later.
import type { Deps, Env, Lang } from './env';
import { RetryLater, vatInside } from './keycrm';
import { CRM_COMMENTS } from './messages';
import { decimalToMinor, displayAmount, minorToNumber } from './money';
import type { Quote, QuoteLine } from './quote';

export interface SalesdriveProduct {
  name: string;
  price: number;
  discount: number;
  amount: 1;
  description?: string;
}

export interface SalesdriveOrder {
  getResultData: 1;
  externalId: string;
  fName: string;
  comment: string;
  products: SalesdriveProduct[];
  discount?: number;
}

const sum = (lines: QuoteLine[], key: 'list_minor' | 'discount_minor'): number => lines.reduce((acc, l) => acc + l[key], 0);

/**
 * The canonical quote as a SalesDrive order. `externalId` is the quote number, so a revision (a new quote naming the old one) is a
 * new record. Each position is one non-catalog line (no sku or id) with its chosen answers and quantity in `description`; order
 * lines (delivery, installation) and VAT are separate lines so SalesDrive never discounts them; every discount is a fixed amount.
 * When the prices include VAT (`totals.prices_include_vat`) the lines already hold it, so no VAT line is added (it would count the
 * VAT twice) and the comment names it instead.
 * Cost and margin are never sent (rule 43). Amounts are copied from the quote and only converted from minor units.
 */
export function buildSalesdriveOrder(quote: Quote, env: Pick<Env, 'ADMIN_UI_URL'>, lang: Lang): SalesdriveOrder {
  const c = quote.currency;
  const text = CRM_COMMENTS[lang];
  const products: SalesdriveProduct[] = quote.positions.map((p) => {
    const details = [
      ...p.properties.map((x) => `${x.name}: ${x.unit ? `${x.value} ${x.unit}` : x.value}`),
      `${text.quantity}: ${p.quantity}`,
    ];
    return {
      name: p.label ?? p.catalog_name,
      price: minorToNumber(sum(p.lines, 'list_minor'), c),
      discount: minorToNumber(sum(p.lines, 'discount_minor'), c),
      amount: 1,
      description: details.join('; '),
    };
  });
  for (const line of quote.order_lines) {
    products.push({
      name: line.name,
      price: minorToNumber(line.list_minor, c),
      discount: minorToNumber(line.discount_minor, c),
      amount: 1,
    });
  }
  if (quote.totals.vat_minor !== null && quote.totals.vat_minor > 0 && vatInside(quote) === null) {
    products.push({
      name: text.vat,
      price: minorToNumber(quote.totals.vat_minor, c),
      discount: 0,
      amount: 1,
    });
  }
  const note = [
    `${text.quote} ${quote.number}${quote.replaces ? ` (${text.revises} ${quote.replaces})` : ''}, ${text.validUntil} ${quote.valid_until}`,
    vatInside(quote) === null ? null : `${text.vatIncluded}: ${displayAmount(vatInside(quote)!, c)}`,
    quote.customer.address ? `${text.address}: ${quote.customer.address}` : null,
    env.ADMIN_UI_URL ? `${text.link}: ${env.ADMIN_UI_URL.replace(/\/+$/, '')}/quotes` : null,
  ].filter((x): x is string => x !== null);
  return {
    getResultData: 1,
    externalId: quote.number,
    fName: quote.customer.name,
    comment: note.join('\n'),
    products,
    ...(quote.totals.order_discount_minor > 0 ? { discount: minorToNumber(quote.totals.order_discount_minor, c) } : {}),
  };
}

/** Writes the order to SalesDrive, checks any returned paymentAmount against the quote total, and returns SalesDrive's order id. */
export async function pushSalesdriveOrder(quote: Quote, env: Env, deps: Deps, lang: Lang): Promise<string | number> {
  const order = buildSalesdriveOrder(quote, env, lang);
  const endpoint = (env.SALESDRIVE_API_URL ?? '').replace(/\/+$/, '');
  const response = await deps.fetch(endpoint, {
    method: 'POST',
    headers: { 'x-api-key': env.SALESDRIVE_API_KEY ?? '', accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify(order),
  });
  if (response.status === 429) throw new RetryLater('salesdrive rate limit', Number(response.headers.get('retry-after') ?? 60) || 60);
  if (!response.ok) throw new Error(`salesdrive answered ${response.status}`);
  const created = (await response.json()) as {
    success?: unknown;
    data?: { orderId?: unknown; paymentAmount?: unknown };
    orderId?: unknown;
    id?: unknown;
    paymentAmount?: unknown;
  };
  if (created.success === false) throw new Error('salesdrive rejected the order');
  const orderId = created.data?.orderId ?? created.orderId ?? created.id;
  if (typeof orderId !== 'number' && typeof orderId !== 'string') {
    throw new Error('salesdrive answered an order without an id');
  }

  const ours = quote.totals.gross_minor ?? quote.totals.net_minor;
  const returnedTotal = created.data?.paymentAmount ?? created.paymentAmount;
  if (typeof returnedTotal === 'number' || typeof returnedTotal === 'string') {
    const theirs = decimalToMinor(returnedTotal, quote.currency);
    if (theirs !== ours) {
      console.warn(
        JSON.stringify({
          event: 'salesdrive_total_mismatch',
          quote: quote.number,
          order: orderId,
          ours_minor: ours,
          salesdrive_minor: theirs,
          currency: quote.currency,
        }),
      );
    }
  }
  return orderId;
}
